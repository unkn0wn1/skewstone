// reset_user_totp uses roleCeiling, the same comparison create_token uses. An equal role is allowed
// (atLeast: the same rank or higher). An operator sits above every site role, so only an operator can reset an operator.
import { describe, expect, it } from 'vitest'
import { createUser } from '../server/services/auth'
import { AppError } from '../server/services/errors'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { callOperation, world } from './agent-helpers'

const REASON = 'The owner asked to reset two-factor sign-in.'

async function statusOf(fn: () => unknown): Promise<number> {
  try {
    await fn()
    return 200
  } catch (error) {
    if (error instanceof AppError) return error.status
    throw error
  }
}

describe('reset_user_totp role ceiling', () => {
  it('an admin resetting an operator is 403 on MCP and in the builder; an editor and an equal admin succeed; an operator resetting an admin succeeds', async () => {
    const w = await world()
    const op = createUser(w.ctx, { email: 'op@example.org', name: 'Op', role: 'admin', isOperator: true, password: 'a-long-test-password' }).user
    const opActor = { id: op.id, role: 'admin' as const, isOperator: true }
    const opToken = authenticateAgent(w.ctx, createAgentToken(w.ctx, opActor, { name: 'Op token', access: 'draft' }).secret, null)

    expect(await statusOf(() => callOperation(w.ctx, w.agent, 'reset_user_totp', { user_id: op.id, reason: REASON }))).toBe(403)
    expect(await statusOf(() => invoke(w.ctx, guiPrincipal(w.admin), 'reset_user_totp', { user_id: op.id }))).toBe(403)

    expect(await statusOf(() => callOperation(w.ctx, w.agent, 'reset_user_totp', { user_id: w.editor.id, reason: REASON }))).toBe(200)
    expect(await statusOf(() => invoke(w.ctx, guiPrincipal(w.admin), 'reset_user_totp', { user_id: w.editor.id }))).toBe(200)

    // Equal role succeeds, matching create_token: atLeast allows the same rank.
    expect(await statusOf(() => callOperation(w.ctx, w.agent, 'reset_user_totp', { user_id: w.admin2.id, reason: REASON }))).toBe(200)
    expect(await statusOf(() => invoke(w.ctx, guiPrincipal(w.admin), 'reset_user_totp', { user_id: w.admin2.id }))).toBe(200)

    expect(await statusOf(() => callOperation(w.ctx, opToken, 'reset_user_totp', { user_id: w.admin.id, reason: REASON }))).toBe(200)
    expect(await statusOf(() => invoke(w.ctx, guiPrincipal(opActor), 'reset_user_totp', { user_id: w.admin.id }))).toBe(200)

    expect(await statusOf(() => callOperation(w.ctx, w.agent, 'reset_user_totp', { user_id: w.admin.id, reason: REASON }))).toBe(409)
    expect(await statusOf(() => invoke(w.ctx, guiPrincipal(w.admin), 'reset_user_totp', { user_id: w.admin.id }))).toBe(409)
  })
})
