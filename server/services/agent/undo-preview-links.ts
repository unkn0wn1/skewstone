// Snapshot capture/restore for create_preview_link (ADR 0029).
// Revoke ops are credential-exempt: undoing would reactivate a share URL the person killed.
import { and, eq } from 'drizzle-orm'
import { previewLinks } from '../../db/schema'
import { iso } from '../context'
import type { OperationUndo } from './undo'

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
      ctx.db.update(previewLinks).set({ revokedAt: null, revokedBy: null }).where(eq(previewLinks.id, s.linkId)).run()
      return
    }
    if (!row.revokedAt) {
      ctx.db.update(previewLinks).set({ revokedAt: iso(ctx), revokedBy: actor.id }).where(eq(previewLinks.id, s.linkId)).run()
    }
  },
}
