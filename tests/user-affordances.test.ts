// GUI list_users carries the row controls. The agent list stays the domain read.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserAffordances } from '../shared/capabilities'
import { createUser } from '../server/services/auth'
import { agentPrincipal, guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import type { ActingAs } from '../server/services/context'
import { AppError } from '../server/services/errors'
import { listUsers } from '../server/services/site-admin'
import { confirmTotp, startTotp } from '../server/services/two-factor'
import { totpCode } from '../server/services/totp'
import { setup } from './helpers'

const KEY = Buffer.alloc(32, 7).toString('base64')
const PASSWORD = 'a-long-test-password'

interface Listed {
  id: string
  email: string
  name: string
  role: string
  isOperator: boolean
  status: string
  totpEnabled: boolean
  affordances?: UserAffordances
}

function enableTotp(s: ReturnType<typeof setup>, userId: string) {
  const started = startTotp(s.ctx, userId)
  confirmTotp(s.ctx, userId, totpCode(started.secret, s.clock.now()))
}

function guiUsers(s: ReturnType<typeof setup>, actor: ActingAs): Listed[] {
  return (invoke(s.ctx, guiPrincipal(actor), 'list_users', {}) as { items: Listed[] }).items
}

function affordances(items: Listed[], id: string): UserAffordances {
  const row = items.find((item) => item.id === id)
  if (!row?.affordances) throw new Error(`No affordances for ${id}`)
  return row.affordances
}

async function codeOf(fn: () => unknown): Promise<string> {
  try {
    await fn()
    return 'ok'
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
}

function operator(s: ReturnType<typeof setup>, email: string, name: string): ActingAs {
  const user = createUser(s.ctx, { email, name, role: 'admin', isOperator: true, password: PASSWORD }).user
  return { id: user.id, role: 'admin', isOperator: true }
}

describe('user affordances on the GUI users list', () => {
  beforeEach(() => vi.stubEnv('SITEBUILDER_SECRET_KEY', KEY))
  afterEach(() => vi.unstubAllEnvs())

  it('tells an admin and an operator what each row allows, and the agent list is unchanged', async () => {
    const s = setup()
    const opal = operator(s, 'opal@example.org', 'Opal')
    enableTotp(s, s.admin2.id)
    enableTotp(s, opal.id)
    enableTotp(s, s.editor.id)
    invoke(s.ctx, guiPrincipal(s.admin), 'update_user', { user_id: s.editor.id, status: 'deactivated' })

    const domain = listUsers(s.ctx, s.admin).items
    const minted = createAgentToken(s.ctx, s.admin, { name: 'Admin token', access: 'draft' })
    const agent = authenticateAgent(s.ctx, minted.secret, null)
    const viaAgent = invoke(s.ctx, agentPrincipal(agent, 'rest'), 'list_users', {}) as { items: Listed[] }
    expect(viaAgent.items).toEqual(domain)
    expect(viaAgent.items.every((item) => !Object.hasOwn(item, 'affordances'))).toBe(true)

    const adminSeen = guiUsers(s, s.admin)
    const operatorSeen = guiUsers(s, opal)
    for (const row of adminSeen) {
      const { affordances: _affordances, ...facts } = row
      expect(facts).toEqual(domain.find((item) => item.id === row.id))
    }

    const none: UserAffordances = { changeRole: false, resetTotp: false, deactivate: false }
    const open: UserAffordances = { changeRole: true, resetTotp: true, deactivate: true }
    expect(affordances(adminSeen, s.admin.id)).toEqual(none)
    expect(affordances(adminSeen, s.admin2.id)).toEqual(open)
    expect(affordances(adminSeen, opal.id)).toEqual(none)
    expect(affordances(adminSeen, s.editor.id)).toEqual({ changeRole: true, resetTotp: true, deactivate: false })

    expect(affordances(operatorSeen, opal.id)).toEqual(none)
    expect(affordances(operatorSeen, s.admin2.id)).toEqual(open)
    expect(affordances(operatorSeen, s.admin.id)).toEqual({ changeRole: true, resetTotp: false, deactivate: true })
    expect(affordances(operatorSeen, s.editor.id)).toEqual({ changeRole: true, resetTotp: true, deactivate: false })

    const adminOf = affordances(adminSeen, s.admin.id)
    const otherOf = affordances(adminSeen, s.admin2.id)
    const opalOf = affordances(adminSeen, opal.id)
    const editorOf = affordances(adminSeen, s.editor.id)
    const publisherOf = affordances(adminSeen, s.publisher.id)
    const editor2Of = affordances(operatorSeen, s.editor2.id)

    const update = (actor: ActingAs, userId: string, patch: { role?: 'publisher' | 'designer' | 'admin' | 'none'; status?: 'active' | 'deactivated' }) =>
      codeOf(() => invoke(s.ctx, guiPrincipal(actor), 'update_user', { user_id: userId, ...patch }))
    const reset = (actor: ActingAs, userId: string) => codeOf(() => invoke(s.ctx, guiPrincipal(actor), 'reset_user_totp', { user_id: userId }))

    expect((await update(s.admin, s.admin.id, { role: 'publisher' })) === 'ok').toBe(adminOf.changeRole)
    expect((await update(s.admin, opal.id, { role: 'designer' })) === 'ok').toBe(opalOf.changeRole)
    expect((await reset(s.admin, opal.id)) === 'ok').toBe(opalOf.resetTotp)
    expect((await reset(s.admin, s.admin.id)) === 'ok').toBe(adminOf.resetTotp)
    expect((await update(s.admin, s.admin.id, { status: 'deactivated' })) === 'ok').toBe(adminOf.deactivate)
    expect((await update(s.admin, opal.id, { status: 'deactivated' })) === 'ok').toBe(opalOf.deactivate)
    expect((await update(opal, opal.id, { role: 'publisher' })) === 'ok').toBe(affordances(operatorSeen, opal.id).changeRole)
    expect((await reset(opal, opal.id)) === 'ok').toBe(affordances(operatorSeen, opal.id).resetTotp)
    expect((await update(opal, opal.id, { status: 'deactivated' })) === 'ok').toBe(affordances(operatorSeen, opal.id).deactivate)

    expect((await reset(s.admin, s.admin2.id)) === 'ok').toBe(otherOf.resetTotp)
    expect((await update(s.admin, s.admin2.id, { role: 'publisher' })) === 'ok').toBe(otherOf.changeRole)
    expect((await update(opal, s.editor2.id, { role: 'publisher' })) === 'ok').toBe(editor2Of.changeRole)
    expect((await reset(opal, s.editor.id)) === 'ok').toBe(editorOf.resetTotp)
    expect((await update(opal, s.editor2.id, { status: 'deactivated' })) === 'ok').toBe(editor2Of.deactivate)

    // Two-factor already off: the button stays hidden. The reset call still succeeds.
    expect(publisherOf.resetTotp).toBe(false)
    expect(await reset(s.admin, s.publisher.id)).toBe('ok')
    // Already deactivated: the control is Reactivate. A repeated deactivate write still succeeds.
    expect(editorOf.deactivate).toBe(false)
    expect(await update(s.admin, s.editor.id, { status: 'deactivated' })).toBe('ok')
    // A site role on an operator is refused, so the select stays disabled. role none is not a site role, and an operator may set it.
    expect(affordances(operatorSeen, opal.id).changeRole).toBe(false)
    expect(await update(opal, opal.id, { role: 'none' })).toBe('ok')

    const second = operator(s, 'opal-two@example.org', 'Opal Two')
    const again = guiUsers(s, s.admin)
    expect(affordances(again, opal.id).deactivate).toBe(true)
    expect(affordances(again, second.id).deactivate).toBe(true)
    expect(await update(s.admin, opal.id, { status: 'deactivated' })).toBe('ok')
    const left = guiUsers(s, s.admin)
    expect(affordances(left, second.id).deactivate).toBe(false)
    expect(await update(s.admin, second.id, { status: 'deactivated' })).not.toBe('ok')
  })
})
