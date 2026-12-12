// Snapshot capture/restore for unpublish_page (ADR 0029).
// Undo republishes through the normal publish path (same live outcome as content undo of a publish).
import { and, eq, isNull } from 'drizzle-orm'
import { pages, redirects } from '../../db/schema'
import type { ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import { requirePage } from '../pages'
import { unpublishPage } from '../publish'
import { publishPage } from '../publish-now'
import type { OperationUndo } from './undo'

function pageIdOf(ctx: ServiceCtx, input: unknown): string {
  const raw = input as { page_id?: string; pageId?: string; path?: string }
  if (raw.page_id || raw.pageId) return (raw.page_id ?? raw.pageId)!
  if (raw.path) {
    const path = raw.path.length > 1 ? raw.path.replace(/\/+$/, '') : raw.path
    const row = ctx.db.select().from(pages).where(and(eq(pages.siteId, ctx.siteId), eq(pages.path, path), isNull(pages.deletedAt))).get()
    if (!row) throw notFound('That page')
    return row.id
  }
  throw new AppError('validation_failed', 'Give page_id or path.', [{ path: 'page_id', message: 'Give page_id or path.' }])
}

function redirectToOf(input: unknown): string | null {
  return (input as { redirect_to?: string | null }).redirect_to ?? (input as { redirectTo?: string | null }).redirectTo ?? null
}

export const unpublishPageUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const pageId = pageIdOf(ctx, input)
    const page = requirePage(ctx, pageId)
    // May be null when capturing the post-unpublish state for the undo row (undo-of-undo).
    return {
      pageId,
      beforePublishedVersionId: page.publishedVersionId,
      publishedPath: page.publishedPath ?? page.path,
      redirectTo: redirectToOf(input),
    }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as {
      pageId: string
      beforePublishedVersionId: string | null
      publishedPath: string
      redirectTo: string | null
    }
    const page = requirePage(ctx, s.pageId)

    if (!s.beforePublishedVersionId) {
      // Undo of a republish (undo-of-undo): take offline again.
      if (page.publishedVersionId) unpublishPage(ctx, actor, s.pageId, s.redirectTo, 'Undo of undo unpublish_page.')
      return
    }

    if (page.publishedVersionId && page.publishedVersionId !== s.beforePublishedVersionId) {
      throw new AppError('conflict', 'Cannot undo this unpublish: the page was published again since.', undefined, {
        conflicts: [page.title],
      })
    }
    if (s.redirectTo && s.publishedPath) {
      ctx.db
        .delete(redirects)
        .where(and(eq(redirects.siteId, ctx.siteId), eq(redirects.fromPath, s.publishedPath), eq(redirects.source, 'unpublish')))
        .run()
    }
    if (!page.publishedVersionId) {
      publishPage(ctx, actor, s.pageId, {
        note: `Undo unpublish (restore ${s.beforePublishedVersionId}).`,
        basis: 'Undo of unpublish_page.',
      })
    }
  },
}
