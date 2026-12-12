// Snapshot capture/restore for delete_page (ADR 0029), mirroring media soft-delete.
// Undo restores from the bin via restoreFromBin. If the page was live at delete and the old path is
// free, republish that sealed version via publishPage({ versionId }). If path/parent is taken, the
// page comes back as a draft at a free address (moved) and is not made live.
import { and, desc, eq } from 'drizzle-orm'
import { changes, pages } from '../../db/schema'
import type { ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import { binPage, requirePage, restoreFromBin } from '../pages'
import { publishPage } from '../publish-now'
import type { OperationUndo } from './undo'

type DeletePageSnap = {
  pageId: string
  wasDeleted: boolean
  /** Sealed version that was live at capture (null if already offline). */
  beforePublishedVersionId: string | null
  path: string
}

function pageRowIncludingDeleted(ctx: ServiceCtx, input: unknown) {
  const raw = input as { page_id?: string; pageId?: string; path?: string }
  if (raw.page_id || raw.pageId) {
    const id = (raw.page_id ?? raw.pageId)!
    const row = ctx.db.select().from(pages).where(and(eq(pages.id, id), eq(pages.siteId, ctx.siteId))).get()
    if (!row) {
      throw new AppError('conflict', 'Cannot undo this delete: the page is no longer in the bin (it may have been purged).', undefined, {
        conflicts: [id],
      })
    }
    return row
  }
  if (raw.path) {
    const path = raw.path.length > 1 ? raw.path.replace(/\/+$/, '') : raw.path
    const row = ctx.db
      .select()
      .from(pages)
      .where(and(eq(pages.siteId, ctx.siteId), eq(pages.path, path)))
      .orderBy(desc(pages.updatedAt))
      .all()
      .find((p) => !p.deletedAt) ?? ctx.db.select().from(pages).where(and(eq(pages.siteId, ctx.siteId), eq(pages.path, path))).get()
    if (!row) throw notFound('That page')
    return row
  }
  throw new AppError('validation_failed', 'Give page_id or path.', [{ path: 'page_id', message: 'Give page_id or path.' }])
}

export const deletePageUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const page = pageRowIncludingDeleted(ctx, input)
    return {
      pageId: page.id,
      wasDeleted: !!page.deletedAt,
      beforePublishedVersionId: page.publishedVersionId,
      path: page.path,
    } satisfies DeletePageSnap
  },
  restore: (ctx, snap, actor) => {
    const s = snap as DeletePageSnap
    if (s.wasDeleted) {
      // Undo of a restore (undo-of-undo): bin again.
      const page = requirePage(ctx, s.pageId)
      if (page.publishedVersionId) {
        binPage(ctx, actor, s.pageId, { takeOffline: true })
      } else {
        binPage(ctx, actor, s.pageId)
      }
      return
    }

    const { moved } = restoreFromBin(ctx, actor, s.pageId)

    // Only put the prior live version back when the page kept its old address. A moved restore
    // would publish under a new URL — leave it as a draft instead.
    if (!moved && s.beforePublishedVersionId) {
      const page = requirePage(ctx, s.pageId)
      if (page.publishedVersionId && page.publishedVersionId !== s.beforePublishedVersionId) {
        throw new AppError('conflict', 'Cannot undo this delete: the page was published again since.', undefined, {
          conflicts: [page.title],
        })
      }
      if (!page.publishedVersionId) {
        publishPage(ctx, actor, s.pageId, {
          versionId: s.beforePublishedVersionId,
          note: `Undo delete_page (restore ${s.beforePublishedVersionId}).`,
          basis: 'Undo of delete_page.',
        })
      }
    }
  },
}

/** Locate the published delete_page snapshot for a binned page (builder bin Restore → admin undo). */
export function findDeletePageChangeId(ctx: ServiceCtx, pageId: string): string | null {
  const rows = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), eq(changes.kind, 'snapshot'), eq(changes.status, 'published')))
    .all()
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!
    const env = row.snapshot as { op?: string; before?: { pageId?: string } } | null
    if (env?.op === 'delete_page' && env.before?.pageId === pageId) return row.id
  }
  return null
}
