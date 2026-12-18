// Clearing the operator flag on a person whose stored role is 'none' needs a role in the same call.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { auditEvents } from '../server/db/schema'
import { accessOf } from '../server/services/people-access'
import { createUser } from '../server/services/auth'
import { inviteUser } from '../server/services/users'
import { addToken, callOperation, code, world } from './agent-helpers'
import { invoke, guiPrincipal } from '../server/services/agent/operations'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

async function operatorWorld() {
  const w = await world()
  const owner = createUser(w.ctx, { email: 'owner@example.org', name: 'Owner', role: 'admin', isOperator: true, password: 'a-long-test-password' }).user
  const operator = { id: owner.id, role: 'admin' as const, isOperator: true }
  const host = inviteUser(w.ctx, operator, { email: 'host@example.org', name: 'Host', role: 'none', isOperator: true }).user
  return { w, operator, host }
}

describe('clearing the operator flag on a person with no content role', () => {
  it('MCP: flag only is refused with 409 and nothing changes; flag plus a role does both in one audited change', async () => {
    const { w, operator, host } = await operatorWorld()
    const agent = addToken({ ctx: w.ctx, admin: operator }, { name: 'Operator AI', access: 'draft' }).agent
    expect(await code(() => callOperation(w.ctx, agent, 'update_user', { user_id: host.id, is_operator: false, reason: REASON }))).toBe('invalid_state')
    expect(accessOf(w.ctx, host.id)).toMatchObject({ role: 'none', isOperator: true })

    const before = w.ctx.db.select().from(auditEvents).all().length
    callOperation(w.ctx, agent, 'update_user', { user_id: host.id, is_operator: false, role: 'designer', reason: REASON })
    expect(accessOf(w.ctx, host.id)).toMatchObject({ role: 'designer', isOperator: false })
    // Exactly one audit row for the change: the operator_cleared row, carrying the flag and the role before and after.
    const rows = w.ctx.db.select().from(auditEvents).all().slice(before).filter((r) => r.targetId === host.id && (r.action === 'user.updated' || r.action.startsWith('user.operator')))
    expect(rows.map((r) => r.action)).toEqual(['user.operator_cleared'])
    expect(rows[0]!.details).toMatchObject({ before: { isOperator: true, role: 'none' }, after: { isOperator: false, role: 'designer' } })
  })

  it('GUI path: the same rule through the shared operation', async () => {
    const { w, operator, host } = await operatorWorld()
    expect(await code(() => invoke(w.ctx, guiPrincipal(operator), 'update_user', { user_id: host.id, isOperator: false }))).toBe('invalid_state')
    expect(accessOf(w.ctx, host.id)).toMatchObject({ role: 'none', isOperator: true })
    invoke(w.ctx, guiPrincipal(operator), 'update_user', { user_id: host.id, isOperator: false, role: 'publisher' })
    expect(accessOf(w.ctx, host.id)).toMatchObject({ role: 'publisher', isOperator: false })
  })
})
