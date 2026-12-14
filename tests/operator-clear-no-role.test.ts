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

    callOperation(w.ctx, agent, 'update_user', { user_id: host.id, is_operator: false, role: 'editor', reason: REASON })
    expect(accessOf(w.ctx, host.id)).toMatchObject({ role: 'editor', isOperator: false })
    const updated = w.ctx.db.select().from(auditEvents).where(eq(auditEvents.targetId, host.id)).all().filter((r) => r.action === 'user.updated')
    expect(updated).toHaveLength(1)
  })

  it('GUI path: the same rule through the shared operation', async () => {
    const { w, operator, host } = await operatorWorld()
    expect(await code(() => invoke(w.ctx, guiPrincipal(operator), 'update_user', { user_id: host.id, isOperator: false }))).toBe('invalid_state')
    expect(accessOf(w.ctx, host.id)).toMatchObject({ role: 'none', isOperator: true })
    invoke(w.ctx, guiPrincipal(operator), 'update_user', { user_id: host.id, isOperator: false, role: 'publisher' })
    expect(accessOf(w.ctx, host.id)).toMatchObject({ role: 'publisher', isOperator: false })
  })
})
