// ADR 0029: invite_user is snapshot-undoable until the invite is accepted (or signed in).
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { authTokens, changes, users } from '../server/db/schema'
import { acceptInvite, createAuthToken, createSession } from '../server/services/auth'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { callOperation, code, world } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

function lastSnapshot(ctx: Parameters<typeof callOperation>[0], op: string) {
  return ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === op)
    .at(-1)!
}

describe('invite_user snapshot undo (ADR 0029)', () => {
  it('MCP: invite_user then undo_change deactivates and invalidates the invite', async () => {
    const w = await world()
    const created = callOperation(w.ctx, w.agent, 'invite_user', {
      email: 'undo-invite@example.org',
      name: 'Undo Invite',
      role: 'editor',
      reason: REASON,
    }) as { user: { id: string; status: string } }
    expect(created.user.status).toBe('invited')
    const userId = created.user.id
    const raw = createAuthToken(w.ctx, userId, 'invite', 7 * 24 * 60 * 60_000)

    const row = lastSnapshot(w.ctx, 'invite_user')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Take the invite back.' })
    expect(w.ctx.db.select().from(users).where(eq(users.id, userId)).get()!.status).toBe('deactivated')
    const unused = w.ctx.db
      .select()
      .from(authTokens)
      .where(eq(authTokens.userId, userId))
      .all()
      .filter((t) => t.purpose === 'invite' && !t.usedAt)
    expect(unused).toHaveLength(0)
    expect(() => acceptInvite(w.ctx, raw, 'Undo Invite', 'a-long-enough-password')).toThrow(/expired or was already used/)
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: invite then admin undo; accept then undo conflicts', async () => {
    const w = await world()
    const created = invoke(w.ctx, guiPrincipal(w.admin), 'invite_user', {
      email: 'gui-invite@example.org',
      name: 'GUI Invite',
      role: 'publisher',
    }) as { user: { id: string; status: string } }
    expect(created.user.status).toBe('invited')
    const userId = created.user.id
    const row = lastSnapshot(w.ctx, 'invite_user')
    expect(row.tokenId).toBeNull()

    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_change', { change_id: row.id, reason: 'Cancel the invite.' })
    expect(w.ctx.db.select().from(users).where(eq(users.id, userId)).get()!.status).toBe('deactivated')

    // Fresh invite, accept, then undo must refuse.
    const again = invoke(w.ctx, guiPrincipal(w.admin), 'invite_user', {
      email: 'accepted@example.org',
      name: 'Accepted',
      role: 'editor',
    }) as { user: { id: string } }
    const acceptRow = lastSnapshot(w.ctx, 'invite_user')
    const raw = createAuthToken(w.ctx, again.user.id, 'invite', 7 * 24 * 60 * 60_000)
    acceptInvite(w.ctx, raw, 'Accepted Person', 'a-long-enough-password')
    expect(w.ctx.db.select().from(users).where(eq(users.id, again.user.id)).get()!.status).toBe('active')
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_change', { change_id: acceptRow.id, reason: 'Too late.' }))).toBe(
      'conflict',
    )
    expect(w.ctx.db.select().from(users).where(eq(users.id, again.user.id)).get()!.status).toBe('active')
  })

  it('active:true never signed in can be undone; after a session it refuses', async () => {
    const w = await world()
    const created = callOperation(w.ctx, w.agent, 'invite_user', {
      email: 'headless@example.org',
      name: 'Headless',
      role: 'publisher',
      active: true,
      reason: REASON,
    }) as { user: { id: string; status: string } }
    expect(created.user.status).toBe('active')
    const neverRow = lastSnapshot(w.ctx, 'invite_user')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: neverRow.id, reason: 'Remove unused headless account.' })
    expect(w.ctx.db.select().from(users).where(eq(users.id, created.user.id)).get()!.status).toBe('deactivated')

    const signed = callOperation(w.ctx, w.agent, 'invite_user', {
      email: 'signed-in@example.org',
      name: 'Signed In',
      role: 'publisher',
      active: true,
      reason: REASON,
    }) as { user: { id: string } }
    createSession(w.ctx, signed.user.id)
    const signedRow = lastSnapshot(w.ctx, 'invite_user')
    expect(await code(() => callOperation(w.ctx, w.agent, 'undo_change', { change_id: signedRow.id, reason: 'They already signed in.' }))).toBe(
      'conflict',
    )
    expect(w.ctx.db.select().from(users).where(eq(users.id, signed.user.id)).get()!.status).toBe('active')
  })

  it('re-invite with the same email after undo reuses the deactivated row', async () => {
    const w = await world()
    const email = 'reuse@example.org'
    const first = callOperation(w.ctx, w.agent, 'invite_user', {
      email,
      name: 'First',
      role: 'editor',
      reason: REASON,
    }) as { user: { id: string } }
    const row = lastSnapshot(w.ctx, 'invite_user')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Take it back.' })
    expect(w.ctx.db.select().from(users).where(eq(users.id, first.user.id)).get()!.status).toBe('deactivated')

    const second = callOperation(w.ctx, w.agent, 'invite_user', {
      email,
      name: 'Second',
      role: 'publisher',
      reason: REASON,
    }) as { user: { id: string; name: string; status: string; role: string } }
    expect(second.user.id).toBe(first.user.id)
    expect(second.user.status).toBe('invited')
    expect(second.user.name).toBe('Second')
    expect(second.user.role).toBe('publisher')
  })

  it('restore throws not_found when the snapshotted user is missing', async () => {
    const w = await world()
    callOperation(w.ctx, w.agent, 'invite_user', {
      email: 'gone@example.org',
      name: 'Gone',
      role: 'editor',
      reason: REASON,
    })
    const row = lastSnapshot(w.ctx, 'invite_user')
    const envelope = row.snapshot as { op: string; input: unknown; before: Record<string, unknown> }
    w.ctx.db
      .update(changes)
      .set({ snapshot: { ...envelope, before: { ...envelope.before, userId: 'usr_does_not_exist' } } })
      .where(eq(changes.id, row.id))
      .run()
    expect(await code(() => callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'User already gone.' }))).toBe('not_found')
  })
})
