// update_user is authorised in the user service, so the builder, REST and MCP refuse the same call.
// A publisher or editor, including their agent token, cannot change roles or status.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { users } from '../server/db/schema'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { agentPrincipal, guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken, type SignedInAgent } from '../server/services/agent/tokens'
import { tokenById } from '../server/services/agent/token-store'
import { AppError } from '../server/services/errors'
import { installOf } from '../server/services/install-db'
import { accessOf } from '../server/services/people-access'
import { createUser } from '../server/services/auth'
import type { ActingAs, ServiceCtx } from '../server/services/context'
import { setup } from './helpers'

const REASON = 'The owner asked for this change.'
const MANAGE = { code: 'forbidden', message: 'You may not manage users.' }

type Attack = {
  user_id: string
  role?: 'publisher' | 'designer' | 'admin' | 'none'
  status?: 'active' | 'deactivated'
  is_operator?: boolean
}

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

function person(ctx: ServiceCtx, id: string) {
  const row = ctx.db.select().from(users).where(eq(users.id, id)).get()
  const access = accessOf(ctx, id)
  return { role: access?.role, isOperator: access?.isOperator, status: row?.status }
}

function tokenInput(attack: Attack): Record<string, unknown> {
  return {
    user_id: attack.user_id,
    ...(attack.role ? { role: attack.role } : {}),
    ...(attack.status ? { status: attack.status } : {}),
    ...(attack.is_operator !== undefined ? { is_operator: attack.is_operator } : {}),
    reason: REASON,
  }
}

function guiInput(attack: Attack): Record<string, unknown> {
  return {
    user_id: attack.user_id,
    ...(attack.role ? { role: attack.role } : {}),
    ...(attack.status ? { status: attack.status } : {}),
    ...(attack.is_operator !== undefined ? { isOperator: attack.is_operator } : {}),
  }
}

async function mcpError(ctx: ServiceCtx, agent: SignedInAgent, attack: Attack, via: 'direct' | 'call_tool') {
  const args = tokenInput(attack)
  const params = via === 'direct' ? { name: 'update_user', arguments: args } : { name: 'call_tool', arguments: { name: 'update_user', arguments: args } }
  const res = (await handleRpc(ctx, agent, rpc('tools/call', params))) as {
    result: { isError?: boolean; structuredContent?: { error?: { code?: string; message?: string } } }
  }
  return res.result.isError ? (res.result.structuredContent?.error ?? null) : null
}

async function thrown(fn: () => unknown): Promise<AppError | null> {
  try {
    await fn()
    return null
  } catch (e) {
    if (e instanceof AppError) return e
    throw e
  }
}

function expectManage(error: { code?: string; message?: string } | AppError | null) {
  expect(error).toMatchObject(MANAGE)
  if (error instanceof AppError) {
    expect(error.status).toBe(403)
    expect(error.toBody()).toEqual({ error: MANAGE })
  }
}

describe('update_user refuses a publisher or editor on every door', () => {
  for (const role of ['publisher', 'designer'] as const) {
    it(`${role}: MCP, REST and the GUI refuse raising their owner, changing someone else, deactivating them, and setting operator`, async () => {
      const s = setup()
      const owner = role === 'publisher' ? s.publisher : s.editor
      const minted = createAgentToken(s.ctx, s.admin, { name: `${role} token`, access: 'draft', ownerUserId: owner.id })
      const agent = authenticateAgent(s.ctx, minted.secret, null)
      const attacks: Attack[] = [
        { user_id: owner.id, role: 'admin' },
        { user_id: s.admin2.id, role: 'publisher' },
        { user_id: s.editor2.id, status: 'deactivated' },
        { user_id: s.editor2.id, is_operator: true },
      ]
      const watched = [owner.id, s.admin2.id, s.editor2.id]
      for (const attack of attacks) {
        const before = Object.fromEntries(watched.map((id) => [id, person(s.ctx, id)]))
        expectManage(await mcpError(s.ctx, agent, attack, 'direct'))
        expectManage(await mcpError(s.ctx, agent, attack, 'call_tool'))
        expectManage(await thrown(() => invoke(s.ctx, agentPrincipal(agent, 'rest'), 'update_user', tokenInput(attack))))
        expectManage(await thrown(() => invoke(s.ctx, guiPrincipal(owner), 'update_user', guiInput(attack))))
        expect(Object.fromEntries(watched.map((id) => [id, person(s.ctx, id)]))).toEqual(before)
      }
    })
  }

  it('a publisher token gets forbidden for an unknown user id, over MCP and REST', async () => {
    const s = setup()
    const minted = createAgentToken(s.ctx, s.admin, { name: 'Publisher unknown', access: 'draft', ownerUserId: s.publisher.id })
    const agent = authenticateAgent(s.ctx, minted.secret, null)
    const attack: Attack = { user_id: 'usr_00000000000000000000000000', role: 'designer' }
    expectManage(await mcpError(s.ctx, agent, attack, 'direct'))
    expectManage(await mcpError(s.ctx, agent, attack, 'call_tool'))
    expectManage(await thrown(() => invoke(s.ctx, agentPrincipal(agent, 'rest'), 'update_user', tokenInput(attack))))

    const admin = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.admin, { name: 'Admin unknown', access: 'draft' }).secret, null)
    const missing = await thrown(() => invoke(s.ctx, agentPrincipal(admin, 'rest'), 'update_user', tokenInput(attack)))
    expect(missing?.code).toBe('not_found')
    expect(missing?.status).toBe(404)
  })
})

describe('an admin and an operator may still change users', () => {
  it('an admin token and the GUI can change a role, deactivate and reactivate, and cannot grant operator', async () => {
    const s = setup()
    const minted = createAgentToken(s.ctx, s.admin, { name: 'Admin token', access: 'draft' })
    const agent = authenticateAgent(s.ctx, minted.secret, null)

    invoke(s.ctx, agentPrincipal(agent, 'rest'), 'update_user', { user_id: s.editor.id, role: 'publisher', reason: REASON })
    expect(person(s.ctx, s.editor.id).role).toBe('publisher')
    await handleRpc(s.ctx, agent, rpc('tools/call', { name: 'update_user', arguments: { user_id: s.editor.id, role: 'designer', reason: REASON } }))
    expect(person(s.ctx, s.editor.id).role).toBe('designer')

    invoke(s.ctx, guiPrincipal(s.admin), 'update_user', { user_id: s.publisher.id, status: 'deactivated' })
    expect(person(s.ctx, s.publisher.id).status).toBe('deactivated')
    invoke(s.ctx, guiPrincipal(s.admin), 'update_user', { user_id: s.publisher.id, status: 'active' })
    expect(person(s.ctx, s.publisher.id).status).toBe('active')

    const op = await thrown(() => invoke(s.ctx, agentPrincipal(agent, 'rest'), 'update_user', { user_id: s.editor.id, is_operator: true, reason: REASON }))
    expect(op?.status).toBe(403)
    expect(op?.code).toBe('forbidden')
    expect(op?.message).toBe('Only an operator can change the operator setting.')
    expect(person(s.ctx, s.editor.id).isOperator).toBe(false)
  })

  it('an operator token can change a role and grant then clear the operator flag', async () => {
    const s = setup()
    const { user } = createUser(s.ctx, { email: 'op@example.org', name: 'Op', role: 'admin', isOperator: true, password: 'a-long-test-password' })
    const operator: ActingAs = { id: user.id, role: 'admin', isOperator: true }
    const minted = createAgentToken(s.ctx, operator, { name: 'Operator token', access: 'draft' })
    const agent = authenticateAgent(s.ctx, minted.secret, null)

    invoke(s.ctx, agentPrincipal(agent, 'mcp'), 'update_user', { user_id: s.editor.id, role: 'publisher', reason: REASON })
    expect(person(s.ctx, s.editor.id).role).toBe('publisher')
    invoke(s.ctx, agentPrincipal(agent, 'rest'), 'update_user', { user_id: s.editor.id, is_operator: true, reason: REASON })
    expect(person(s.ctx, s.editor.id).isOperator).toBe(true)
    invoke(s.ctx, guiPrincipal(operator), 'update_user', { user_id: s.editor.id, isOperator: false })
    expect(person(s.ctx, s.editor.id).isOperator).toBe(false)
  })
})

describe('other user-management calls', () => {
  it('invite_user is already refused for a publisher on MCP, REST and the GUI, and nothing is created', async () => {
    const s = setup()
    const minted = createAgentToken(s.ctx, s.admin, { name: 'Pub token', access: 'draft', ownerUserId: s.publisher.id })
    const agent = authenticateAgent(s.ctx, minted.secret, null)
    const before = s.ctx.db.select().from(users).all().length
    const invite = { email: 'newcomer@example.org', name: 'Newcomer', role: 'admin' as const }
    const mcp = (await handleRpc(s.ctx, agent, rpc('tools/call', { name: 'invite_user', arguments: { ...invite, reason: REASON } }))) as {
      result: { isError?: boolean; structuredContent?: { error?: { code?: string; message?: string } } }
    }
    const rest = await thrown(() => invoke(s.ctx, agentPrincipal(agent, 'rest'), 'invite_user', { ...invite, reason: REASON }))
    const gui = await thrown(() => invoke(s.ctx, guiPrincipal(s.publisher), 'invite_user', invite))
    expect(mcp.result.structuredContent?.error).toMatchObject({ code: 'forbidden', message: rest?.message })
    expect(rest?.status).toBe(403)
    expect(gui?.toBody()).toEqual(rest?.toBody())
    expect(s.ctx.db.select().from(users).all().length).toBe(before)
  })

  it('update_token on someone else\'s token is already refused for a publisher and an editor', async () => {
    const s = setup()
    const adminTok = createAgentToken(s.ctx, s.admin, { name: 'Admin token', access: 'draft' })
    for (const owner of [s.publisher, s.editor]) {
      const minted = createAgentToken(s.ctx, s.admin, { name: `${owner.role} token`, access: 'draft', ownerUserId: owner.id })
      const agent = authenticateAgent(s.ctx, minted.secret, null)
      const patch = { token_id: adminTok.token.id, status: 'paused' as const }
      const mcp = (await handleRpc(s.ctx, agent, rpc('tools/call', { name: 'update_token', arguments: { ...patch, reason: REASON } }))) as {
        result: { isError?: boolean; structuredContent?: { error?: { code?: string; message?: string } } }
      }
      const rest = await thrown(() => invoke(s.ctx, agentPrincipal(agent, 'rest'), 'update_token', { ...patch, reason: REASON }))
      const gui = await thrown(() => invoke(s.ctx, guiPrincipal(owner), 'update_token', patch))
      expect(mcp.result.structuredContent?.error).toMatchObject({ code: 'forbidden', message: rest?.message })
      expect(rest?.status).toBe(403)
      expect(gui?.toBody()).toEqual(rest?.toBody())
      expect(tokenById(installOf(s.ctx), adminTok.token.id)?.status).toBe('active')
    }
  })
})
