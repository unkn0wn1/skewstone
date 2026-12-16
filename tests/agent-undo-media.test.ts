// ADR 0029: media metadata snapshots + soft-delete via undo_change.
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

  it('GUI: set_media_focal_point stores the point, then admin undo restores it', async () => {
    const w = await world()
    const before = w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!
    invoke(w.ctx, guiPrincipal(w.admin), 'set_media_focal_point', { media_id: SAMPLE, focal: { x: 50, y: 20 }, reason: 'Keep the subject in view.' })
    expect(w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!.focalX).toBe(960)
    expect(w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!.focalY).toBe(216)
    const row = lastSnapshot(w.ctx, 'set_media_focal_point')
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Restore focal.' })
    const after = w.ctx.db.select().from(media).where(eq(media.id, SAMPLE)).get()!
    expect(after.focalX).toBe(before.focalX)
    expect(after.focalY).toBe(before.focalY)
  })

  it('MCP: delete_media then undo_change restores from the bin', async () => {
    const w = await world()
    // Unused sample video so bin is allowed (image sample is on the live events page).
    const videoId = 'med_00000000000000000000000002'
    callOperation(w.ctx, w.agent, 'delete_media', { media_id: videoId, reason: REASON })
    expect(w.ctx.db.select().from(media).where(eq(media.id, videoId)).get()!.deletedAt).toBeTruthy()
    const bin = callOperation(w.ctx, w.agent, 'list_media', { deleted: true }) as { media: { media_id: string }[]; deleted: boolean }
    expect(bin.deleted).toBe(true)
    expect(bin.media.some((m) => m.media_id === videoId)).toBe(true)
    const row = lastSnapshot(w.ctx, 'delete_media')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the video back.' })
    expect(getMedia(w.ctx, videoId).media.deletedAt).toBeNull()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: delete_media then admin undo restores; list_media deleted lists the bin', async () => {
    const w = await world()
    const videoId = 'med_00000000000000000000000002'
    const row0 = w.ctx.db.select().from(media).where(eq(media.id, videoId)).get()!
    if (row0.deletedAt) {
      w.ctx.db.update(media).set({ deletedAt: null }).where(eq(media.id, videoId)).run()
    }
    invoke(w.ctx, guiPrincipal(w.admin), 'delete_media', { media_id: videoId, reason: REASON })
    const bin = invoke(w.ctx, guiPrincipal(w.admin), 'list_media', { deleted: true }) as { items: { id: string }[] }
    expect(bin.items.some((i) => i.id === videoId)).toBe(true)
    const row = lastSnapshot(w.ctx, 'delete_media')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Restore from bin.' })
    expect(getMedia(w.ctx, videoId).media.deletedAt).toBeNull()
  })
})
