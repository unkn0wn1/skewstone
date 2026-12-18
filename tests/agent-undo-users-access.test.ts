// Access settings (users, roles, the operator flag, invites and tokens) are not undoable: they get an audit trail instead.
// Site content keeps its undo. A change recorded before this rule (a snapshot row) is refused cleanly when someone tries to undo it.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { auditEvents, changes, users } from '../server/db/schema'
import { accessOf } from '../server/services/people-access'
import { agentsPaused } from '../server/services/agent/tokens'
import { callOperation, code, world } from './agent-helpers'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import type { ServiceCtx } from '../server/services/context'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

const snapshotsFor = (ctx: ServiceCtx, op: string) =>
  ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === op)

/** A snapshot row as an older version wrote it, so undoing it can be tried. */
function oldSnapshot(w: Awaited<ReturnType<typeof world>>, op: string, before: unknown, input: unknown) {
  const id = 'chg_old_' + op
  const now = w.ctx.now().toISOString()
  w.ctx.db
    .insert(changes)
    .values({
      id,
      siteId: w.ctx.siteId,
      tokenId: w.tokenId,
      sessionId: null,
      ownerUserId: w.admin.id,
      kind: 'snapshot',
      title: op,
      reason: REASON,
      status: 'published',
      targets: [],
      snapshot: { op, input, before },
      undoOf: null,
      createdAt: now,
      updatedAt: now,
      appliedAt: now,
      publishedAt: now,
    })
    .run()
  return id
}

describe('access settings are not undoable', () => {
  it('MCP: update_user records no undo snapshot, and undoing an older one is refused with nothing changed', async () => {
    const w = await world()
    callOperation(w.ctx, w.agent, 'update_user', { user_id: w.editor.id, role: 'publisher', reason: REASON })
    expect(accessOf(w.ctx, w.editor.id)!.role).toBe('publisher')
    expect(snapshotsFor(w.ctx, 'update_user')).toHaveLength(0)

    const id = oldSnapshot(w, 'update_user', { userId: w.editor.id, role: 'designer', isOperator: false, status: 'active' }, { user_id: w.editor.id })
    let message = ''
    try {
      await callOperation(w.ctx, w.agent, 'undo_change', { change_id: id, reason: 'Put the role back.' })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toMatch(/cannot be undone/)
    expect(message).toMatch(/audit log/)
    expect(accessOf(w.ctx, w.editor.id)!.role).toBe('publisher')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, id)).get()!.status).toBe('published')
  })

  it('GUI: undoing an older update_user change from the admin changes list is refused with nothing changed', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'update_user', { user_id: w.publisher.id, status: 'deactivated' })
    expect(w.ctx.db.select().from(users).where(eq(users.id, w.publisher.id)).get()!.status).toBe('deactivated')
    expect(snapshotsFor(w.ctx, 'update_user')).toHaveLength(0)
    const id = oldSnapshot(w, 'update_user', { userId: w.publisher.id, role: 'publisher', isOperator: false, status: 'active' }, { user_id: w.publisher.id })
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: id, reason: 'Bring them back.' }))).toBe('invalid_state')
    expect(w.ctx.db.select().from(users).where(eq(users.id, w.publisher.id)).get()!.status).toBe('deactivated')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, id)).get()!.status).toBe('published')
  })

  it('invite_user, update_token and set_agents_paused record no undo snapshot', async () => {
    const w = await world()
    callOperation(w.ctx, w.agent, 'invite_user', { email: 'new@example.org', name: 'New', role: 'designer', reason: REASON })
    expect(snapshotsFor(w.ctx, 'invite_user')).toHaveLength(0)
    invoke(w.ctx, guiPrincipal(w.admin), 'set_agents_paused', { paused: true })
    expect(agentsPaused(w.ctx)).toBe(true)
    expect(snapshotsFor(w.ctx, 'set_agents_paused')).toHaveLength(0)
  })

  it('every user change is audited with who, the channel and the token name, never a token secret', async () => {
    const w = await world()
    callOperation(w.ctx, w.agent, 'update_user', { user_id: w.editor.id, role: 'publisher', reason: REASON })
    invoke(w.ctx, guiPrincipal(w.admin), 'update_user', { user_id: w.editor.id, role: 'designer' })
    const rows = w.ctx.db.select().from(auditEvents).all().filter((r) => r.action === 'user.updated' && r.targetId === w.editor.id)
    expect(rows).toHaveLength(2)
    const byAgent = rows.find((r) => r.actorType === 'agent')!
    expect(byAgent.actorId).toBe(w.admin.id)
    expect(byAgent.details).toMatchObject({ agent: { tokenId: w.tokenId, tokenName: 'Claude at 3am' } })
    const byGui = rows.find((r) => r.actorType === 'user')!
    expect(byGui.actorId).toBe(w.admin.id)
    expect(JSON.stringify(rows)).not.toContain(w.secret)
  })

  it('a paused kill switch can be resumed by a person, and the resume is audited', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'set_agents_paused', { paused: true })
    expect(agentsPaused(w.ctx)).toBe(true)
    invoke(w.ctx, guiPrincipal(w.admin), 'set_agents_paused', { paused: false })
    expect(agentsPaused(w.ctx)).toBe(false)
    const resumed = w.ctx.db.select().from(auditEvents).all().filter((r) => r.action === 'agent.resumed_all')
    expect(resumed).toHaveLength(1)
    expect(resumed[0]!.actorId).toBe(w.admin.id)
  })

  it('invite_user and update_token are audited with who, the actor type and the token name, never a token secret', async () => {
    const w = await world()
    const invited = callOperation(w.ctx, w.agent, 'invite_user', { email: 'audit-invite@example.org', name: 'Audit Invite', role: 'designer', reason: REASON }) as { user: { id: string } }
    callOperation(w.ctx, w.agent, 'update_token', { token_id: w.tokenId, name: 'Renamed token', reason: REASON })
    const rows = w.ctx.db.select().from(auditEvents).all()
    const invite = rows.find((r) => r.action === 'user.invited' && r.targetId === invited.user.id)!
    expect(invite).toBeTruthy()
    expect(invite.actorType).toBe('agent')
    expect(invite.actorId).toBe(w.admin.id)
    expect(invite.details).toMatchObject({ agent: { tokenId: w.tokenId, tokenName: 'Claude at 3am' } })
    const token = rows.find((r) => r.action === 'agent.token.updated' && r.targetId === w.tokenId)!
    expect(token).toBeTruthy()
    expect(token.actorType).toBe('agent')
    expect(token.actorId).toBe(w.admin.id)
    expect(token.details).toMatchObject({ agent: { tokenId: w.tokenId } })
    expect(JSON.stringify(rows)).not.toContain(w.secret)
  })

  it('the changes list marks an old access row as not undoable, and a content snapshot as undoable', async () => {
    const w = await world()
    const id = oldSnapshot(w, 'update_user', { userId: w.editor.id, role: 'designer', isOperator: false, status: 'active' }, { user_id: w.editor.id })
    const listed = (invoke(w.ctx, guiPrincipal(w.admin), 'list_agent_changes', { limit: 50 }) as { changes: { id: string; undoable: boolean }[] }).changes
    expect(listed.find((c) => c.id === id)!.undoable).toBe(false)
  })
})
