// Snapshot capture/restore for preview-link writes (ADR 0029).
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { previewLinks } from '../../db/schema'
import { iso } from '../context'
import { notFound } from '../errors'
import type { OperationUndo } from './undo'

function linkIdOf(input: unknown): string {
  const raw = input as { link_id?: string; linkId?: string }
  return raw.link_id ?? raw.linkId ?? ''
}

/** create_preview_link: undo revokes the created link (secret is not restored). */
export const createPreviewLinkUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({ linkId: null as string | null, wasRevoked: false }),
  after: (_ctx, _input, result) => {
    const link = (result as { link?: { id?: string; revokedAt?: string | null } } | undefined)?.link
    return { linkId: link?.id ?? null, wasRevoked: !!link?.revokedAt }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { linkId: string | null; wasRevoked?: boolean }
    if (!s.linkId) return
    const row = ctx.db.select().from(previewLinks).where(and(eq(previewLinks.id, s.linkId), eq(previewLinks.siteId, ctx.siteId))).get()
    if (!row) return
    if (s.wasRevoked) {
      // Undoing an undo-revoke: clear revokedAt so the link works again.
      ctx.db.update(previewLinks).set({ revokedAt: null, revokedBy: null }).where(eq(previewLinks.id, s.linkId)).run()
      return
    }
    if (!row.revokedAt) {
      ctx.db.update(previewLinks).set({ revokedAt: iso(ctx), revokedBy: actor.id }).where(eq(previewLinks.id, s.linkId)).run()
    }
  },
}

/** revoke_preview_link: undo clears revokedAt. */
export const revokePreviewLinkUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = linkIdOf(input)
    const row = ctx.db.select().from(previewLinks).where(and(eq(previewLinks.id, id), eq(previewLinks.siteId, ctx.siteId))).get()
    if (!row) throw notFound('That preview link')
    return { linkId: id, revokedAt: row.revokedAt, revokedBy: row.revokedBy }
  },
  restore: (ctx, snap) => {
    const s = snap as { linkId: string; revokedAt: string | null; revokedBy: string | null }
    ctx.db
      .update(previewLinks)
      .set({ revokedAt: s.revokedAt, revokedBy: s.revokedBy })
      .where(and(eq(previewLinks.id, s.linkId), eq(previewLinks.siteId, ctx.siteId)))
      .run()
  },
}

/** revoke_all_preview_links: undo clears revokedAt on the ids that were active. */
export const revokeAllPreviewLinksUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => {
    const ids = ctx.db
      .select({ id: previewLinks.id })
      .from(previewLinks)
      .where(and(eq(previewLinks.siteId, ctx.siteId), isNull(previewLinks.revokedAt)))
      .all()
      .map((r) => r.id)
    return { activeIds: ids }
  },
  restore: (ctx, snap) => {
    const s = snap as { activeIds: string[] }
    if (!s.activeIds.length) return
    ctx.db
      .update(previewLinks)
      .set({ revokedAt: null, revokedBy: null })
      .where(and(eq(previewLinks.siteId, ctx.siteId), inArray(previewLinks.id, s.activeIds)))
      .run()
  },
}
