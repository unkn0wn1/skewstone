// Access settings (users, roles, the operator flag, invites and tokens) are not undoable: they get an audit trail instead.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, users } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { callOperation, code, world } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

const inviteSnapshots = (ctx: Parameters<typeof callOperation>[0]) =>
  ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === 'invite_user')

describe('invite_user is not undoable', () => {
  it('MCP: invite_user records no undo snapshot and the invited account stays as it is', async () => {
    const w = await world()
    const invited = callOperation(w.ctx, w.agent, 'invite_user', { email: 'undo-invite@example.org', name: 'Undo Invite', role: 'designer', reason: REASON }) as { user: { id: string } }
    expect(inviteSnapshots(w.ctx)).toHaveLength(0)
    expect(w.ctx.db.select().from(users).where(eq(users.id, invited.user.id)).get()!.status).toBe('invited')
  })

  it('GUI: invite records no undo snapshot', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'invite_user', { email: 'gui-invite@example.org', name: 'Gui Invite', role: 'designer' })
    expect(inviteSnapshots(w.ctx)).toHaveLength(0)
  })

  it('re-invite with the same email after deactivation reuses the deactivated row', async () => {
    const w = await world()
    const email = 'reuse@example.org'
    const first = callOperation(w.ctx, w.agent, 'invite_user', { email, name: 'First', role: 'designer', reason: REASON }) as { user: { id: string } }
    callOperation(w.ctx, w.agent, 'update_user', { user_id: first.user.id, status: 'deactivated', reason: REASON })
    expect(w.ctx.db.select().from(users).where(eq(users.id, first.user.id)).get()!.status).toBe('deactivated')

    const second = callOperation(w.ctx, w.agent, 'invite_user', { email, name: 'Second', role: 'publisher', reason: REASON }) as { user: { id: string; name: string; status: string; role: string } }
    expect(second.user.id).toBe(first.user.id)
    expect(second.user.status).toBe('invited')
    expect(second.user.name).toBe('Second')
    expect(second.user.role).toBe('publisher')
  })
})
