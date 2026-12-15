// update_user needs users.manage on every door. The GUI handler used to be the only place that checked it, so a
// publisher's or an editor's token could change roles and status over MCP and REST.
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { users } from '../server/db/schema'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { agentPrincipal, guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken, type SignedInAgent } from '../server/services/agent/tokens'
import type { ActingAs } from '../server/services/context'
import { accessOf } from '../server/services/people-access'
import { code, world, type World } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

function tokenFor(w: World, person: ActingAs): SignedInAgent {
  return authenticateAgent(w.ctx, createAgentToken(w.ctx, person, { name: 'Test token', access: 'draft' }).secret, null)
}

async function viaMcp(w: World, agent: SignedInAgent, args: Record<string, unknown>): Promise<string> {
  const msg: RpcRequest = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'update_user', arguments: { ...args, reason: REASON } } }
  const res = (await handleRpc(w.ctx, agent, msg)) as { result: { isError: boolean; structuredContent?: { error?: { code?: string } } } }
  return res.result.isError ? (res.result.structuredContent?.error?.code ?? 'error') : 'ok'
}

const viaRest = (w: World, agent: SignedInAgent, args: Record<string, unknown>) =>
  code(() => invoke(w.ctx, agentPrincipal(agent, 'rest'), 'update_user', { ...args, reason: REASON }))

const viaGui = (w: World, actor: ActingAs, args: Record<string, unknown>) => code(() => invoke(w.ctx, guiPrincipal(actor), 'update_user', args))

const statusOf = (w: World, id: string) => w.ctx.db.select({ status: users.status }).from(users).where(and(eq(users.id, id), eq(users.siteId, w.ctx.siteId))).get()?.status

describe('update_user needs users.manage on every door', () => {
  it('a publisher cannot make themselves an admin over MCP, REST or the GUI', async () => {
    for (const door of ['mcp', 'rest', 'gui'] as const) {
      const w = await world()
      const args = { user_id: w.publisher.id, role: 'admin' }
      const result = door === 'mcp' ? await viaMcp(w, tokenFor(w, w.publisher), args) : door === 'rest' ? await viaRest(w, tokenFor(w, w.publisher), args) : await viaGui(w, w.publisher, args)
      expect(result, door).toBe('forbidden')
      expect(accessOf(w.ctx, w.publisher.id)?.role, door).toBe('publisher')
    }
  })

  it("an editor's token cannot demote or deactivate an admin", async () => {
    const w = await world()
    const editor = tokenFor(w, w.editor)
    expect(await viaMcp(w, editor, { user_id: w.admin2.id, role: 'publisher' })).toBe('forbidden')
    expect(await viaRest(w, editor, { user_id: w.admin.id, status: 'deactivated' })).toBe('forbidden')
    expect(accessOf(w.ctx, w.admin2.id)?.role).toBe('admin')
    expect(statusOf(w, w.admin.id)).toBe('active')
  })

  it('refuses before looking the person up, so a refused caller cannot tell who exists', async () => {
    const w = await world()
    expect(await viaRest(w, tokenFor(w, w.publisher), { user_id: 'usr_00000000000000000000000000', role: 'editor' })).toBe('forbidden')
  })

  it("an admin's token and an admin in the GUI still change roles", async () => {
    const w = await world()
    expect(await viaMcp(w, w.agent, { user_id: w.editor.id, role: 'publisher' })).toBe('ok')
    expect(accessOf(w.ctx, w.editor.id)?.role).toBe('publisher')
    expect(await viaRest(w, w.agent, { user_id: w.editor.id, role: 'editor' })).toBe('ok')
    expect(await viaGui(w, w.admin, { user_id: w.editor.id, status: 'deactivated' })).toBe('ok')
    expect(statusOf(w, w.editor.id)).toBe('deactivated')
  })
})
