// ADR 0029: update_token is snapshot-undoable (not credential-exempt).
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { addToken, callOperation, code, world } from './agent-helpers'
import { requireAgentToken, revokeAgentToken } from '../server/services/agent/tokens'
import { regenerateAgentToken } from '../server/services/agent/user-tokens'
import { tokenById } from '../server/services/agent/token-store'
import { installOf } from '../server/services/install-db'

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

describe('update_token snapshot undo (ADR 0029)', () => {
  it('MCP: update_token then undo_change restores access and pause', async () => {
    const w = await world()
    const other = addToken(w, { name: 'Drafting', access: 'draft' })
    expect(requireAgentToken(w.ctx, other.id).access).toBe('draft')
    expect(requireAgentToken(w.ctx, other.id).status).toBe('active')

    callOperation(w.ctx, w.agent, 'update_token', {
      token_id: other.id,
      access: 'read',
      status: 'paused',
      name: 'Paused reader',
      reason: REASON,
    })
    expect(requireAgentToken(w.ctx, other.id).access).toBe('read')
    expect(requireAgentToken(w.ctx, other.id).status).toBe('paused')
    expect(requireAgentToken(w.ctx, other.id).name).toBe('Paused reader')

    const row = lastSnapshot(w.ctx, 'update_token')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the token settings back.' })
    const after = requireAgentToken(w.ctx, other.id)
    expect(after.access).toBe('draft')
    expect(after.status).toBe('active')
    expect(after.name).toBe('Drafting')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: update_token then admin undo restores; revoke and rotate conflict', async () => {
    const w = await world()
    const other = addToken(w, { name: 'GUI token', access: 'read' })
    invoke(w.ctx, guiPrincipal(w.admin), 'update_token', { token_id: other.id, access: 'draft', name: 'Widened' })
    expect(requireAgentToken(w.ctx, other.id).access).toBe('draft')

    const row = lastSnapshot(w.ctx, 'update_token')
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_change', { change_id: row.id, reason: 'Narrow it again.' })
    expect(requireAgentToken(w.ctx, other.id).access).toBe('read')
    expect(requireAgentToken(w.ctx, other.id).name).toBe('GUI token')

    // Update again, then revoke → undo must refuse (never un-revoke).
    invoke(w.ctx, guiPrincipal(w.admin), 'update_token', { token_id: other.id, status: 'paused' })
    const pausedRow = lastSnapshot(w.ctx, 'update_token')
    revokeAgentToken(w.ctx, w.admin, other.id)
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_change', { change_id: pausedRow.id, reason: 'Should not un-revoke.' }))).toBe(
      'conflict',
    )
    expect(tokenById(installOf(w.ctx), other.id)!.status).toBe('revoked')

    // Fresh token: update, rotate → undo conflicts.
    const rotated = addToken(w, { name: 'Rotate me', access: 'draft' })
    invoke(w.ctx, guiPrincipal(w.admin), 'update_token', { token_id: rotated.id, access: 'read' })
    const rotateRow = lastSnapshot(w.ctx, 'update_token')
    regenerateAgentToken(w.ctx, w.admin, rotated.id)
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_change', { change_id: rotateRow.id, reason: 'Should not undo after rotate.' }))).toBe(
      'conflict',
    )
  })

  it('token B cannot undo a narrowing (or self-pause) to widen or resume itself', async () => {
    const w = await world()
    // B starts draft. It pauses itself (allowed); that snapshot still holds access=draft.
    const b = addToken(w, { name: 'Token B', access: 'draft' })
    callOperation(w.ctx, b.agent, 'update_token', { token_id: b.id, status: 'paused', reason: REASON })
    expect(requireAgentToken(w.ctx, b.id).status).toBe('paused')
    const pauseRow = lastSnapshot(w.ctx, 'update_token')

    // Resume via update_token or via undo must both refuse.
    expect(await code(() => callOperation(w.ctx, b.agent, 'update_token', { token_id: b.id, status: 'active', reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(w.ctx, b.agent, 'undo_change', { change_id: pauseRow.id, reason: 'Try to resume myself.' }))).toBe('forbidden')
    expect(requireAgentToken(w.ctx, b.id).status).toBe('paused')

    // Admin resumes B, then narrows access. Undoing the earlier pause would restore access=draft — refuse.
    invoke(w.ctx, guiPrincipal(w.admin), 'update_token', { token_id: b.id, status: 'active' })
    invoke(w.ctx, guiPrincipal(w.admin), 'update_token', { token_id: b.id, access: 'read' })
    expect(requireAgentToken(w.ctx, b.id).access).toBe('read')
    expect(await code(() => callOperation(w.ctx, b.agent, 'undo_change', { change_id: pauseRow.id, reason: 'Widen myself via undo.' }))).toBe('forbidden')
    expect(requireAgentToken(w.ctx, b.id).access).toBe('read')

    // Admin-owned narrow is not B's change. After the narrow, B is read-only so undo_change is refused
    // (and requireOwnChange would not_found anyway). Access stays read.
    const narrowRow = w.ctx.db
      .select()
      .from(changes)
      .where(eq(changes.kind, 'snapshot'))
      .all()
      .filter((r) => (r.snapshot as { op?: string } | null)?.op === 'update_token' && r.tokenId === null)
      .at(-1)!
    expect(await code(() => callOperation(w.ctx, b.agent, 'undo_change', { change_id: narrowRow.id, reason: 'Undo admin narrow.' }))).toBe('forbidden')
    expect(requireAgentToken(w.ctx, b.id).access).toBe('read')
  })
})
