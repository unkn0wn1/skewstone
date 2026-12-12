// ADR 0029: media metadata snapshots + soft-bin restore path.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, media } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { getMedia } from '../server/services/media'
import { callOperation, world } from './agent-helpers'
import { IMG } from './helpers'

const REASON = 'The owner asked for this in the chat.'
const SAMPLE = IMG.media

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

describe('media undo (ADR 0029)', () => {
  it('MCP: set_alt_text then undo_change restores prior alt', async () => {
    const w = await world()
    const before = w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!.alt
    callOperation(w.ctx, w.agent, 'set_alt_text', { media_id: SAMPLE, alt: 'A restored street dog.', reason: REASON })
    expect(w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!.alt).toBe('A restored street dog.')
    const row = lastSnapshot(w.ctx, 'set_alt_text')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the alt back.' })
    expect(w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!.alt).toBe(before)
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: update_media then admin_undo_agent_change restores focal', async () => {
    const w = await world()
    const before = w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!
    invoke(w.ctx, guiPrincipal(w.admin), 'update_media', { media_id: SAMPLE, focalX: 100, focalY: 80 })
    expect(w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!.focalX).toBe(100)
    const row = lastSnapshot(w.ctx, 'update_media')
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Restore focal.' })
    const after = w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!
    expect(after.focalX).toBe(before.focalX)
    expect(after.focalY).toBe(before.focalY)
  })

  it('MCP: delete_media is exempt; restore_deleted_media brings it back', async () => {
    const w = await world()
    // Use the unused sample video so bin is allowed (image sample may be on the live events page).
    const videoId = 'med_00000000000000000000000002'
    callOperation(w.ctx, w.agent, 'delete_media', { media_id: videoId, reason: REASON })
    expect(w.ctx.db.select().from(media).where(eq(media.id, videoId)).get()!.deletedAt).toBeTruthy()
    expect(w.ctx.db.select().from(changes).where(eq(changes.kind, 'snapshot')).all().filter((r) => (r.snapshot as { op?: string } | null)?.op === 'delete_media')).toHaveLength(0)
    const listed = callOperation(w.ctx, w.agent, 'list_deleted_media', {}) as { items: { id: string }[] }
    expect(listed.items.some((i) => i.id === videoId)).toBe(true)
    callOperation(w.ctx, w.agent, 'restore_deleted_media', { media_id: videoId, reason: REASON })
    expect(getMedia(w.ctx, videoId).media.deletedAt).toBeNull()
  })

  it('GUI: delete_media + restore_deleted_media round-trip', async () => {
    const w = await world()
    const videoId = 'med_00000000000000000000000002'
    // Ensure clean for this test if prior left it binned.
    const row = w.ctx.db.select().from(media).where(eq(media.id, videoId)).get()!
    if (row.deletedAt) invoke(w.ctx, guiPrincipal(w.admin), 'restore_deleted_media', { media_id: videoId })
    invoke(w.ctx, guiPrincipal(w.admin), 'delete_media', { media_id: videoId })
    const bin = invoke(w.ctx, guiPrincipal(w.admin), 'list_deleted_media', {}) as { items: { id: string }[] }
    expect(bin.items.some((i) => i.id === videoId)).toBe(true)
    invoke(w.ctx, guiPrincipal(w.admin), 'restore_deleted_media', { media_id: videoId })
    expect(getMedia(w.ctx, videoId).media.deletedAt).toBeNull()
  })
})
