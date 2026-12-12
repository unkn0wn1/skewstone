// Snapshot capture/restore for unpublish_page (ADR 0029).
// Undo puts the prior sealed version live through publishPage({ versionId }) — same queuePublish path as any publish.
import { and, eq } from 'drizzle-orm'
import { redirects } from '../../db/schema'
import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { requirePage } from '../pages'
import { unpublishPage } from '../publish'
import { publishPage } from '../publish-now'
import { resolvePage } from './gateway'
import type { OperationUndo } from './undo'

type UnpublishSnap = {
  pageId: string
  beforePublishedVersionId: string | null
  publishedPath: string
  /** MCP/GUI op input field (snake_case). */
  redirect_to: string | null
  /**
   * Redirect row for publishedPath at capture time, if any.
   * null means none existed — any redirect created by this unpublish is ours to remove.
   */
  priorRedirect: { id: string; toPath: string; source: 'manual' | 'slug_change' | 'unpublish'; statusCode: number } | null
}

function redirectToOf(input: unknown): string | null {
  return (input as { redirect_to?: string | null }).redirect_to ?? null
}

function redirectAt(ctx: ServiceCtx, fromPath: string) {
  return ctx.db
    .select()
    .from(redirects)
    .where(and(eq(redirects.siteId, ctx.siteId), eq(redirects.fromPath, fromPath)))
    .get()
}

function removeUnpublishRedirect(ctx: ServiceCtx, snap: UnpublishSnap) {
  if (!snap.redirect_to || !snap.publishedPath) return
  if (snap.priorRedirect) {
    // Unpublish mutated an existing row — put it back.
    ctx.db
      .update(redirects)
      .set({
        toPath: snap.priorRedirect.toPath,
        source: snap.priorRedirect.source,
        statusCode: snap.priorRedirect.statusCode,
      })
      .where(and(eq(redirects.siteId, ctx.siteId), eq(redirects.id, snap.priorRedirect.id)))
      .run()
    return
  }
  // None existed at capture: delete only the row now at that fromPath (unique per site).
  ctx.db.delete(redirects).where(and(eq(redirects.siteId, ctx.siteId), eq(redirects.fromPath, snap.publishedPath))).run()
}

export const unpublishPageUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const page = resolvePage(ctx, input as { page_id?: string; path?: string })
    const publishedPath = page.publishedPath ?? page.path
    const existing = redirectAt(ctx, publishedPath)
    return {
      pageId: page.id,
      beforePublishedVersionId: page.publishedVersionId,
      publishedPath,
      redirect_to: redirectToOf(input),
      priorRedirect: existing
        ? { id: existing.id, toPath: existing.toPath, source: existing.source, statusCode: existing.statusCode }
        : null,
    } satisfies UnpublishSnap
  },
  restore: (ctx, snap, actor) => {
    const s = snap as UnpublishSnap
    const page = requirePage(ctx, s.pageId)

    if (!s.beforePublishedVersionId) {
      // Undo of a republish (undo-of-undo): take offline again with the same redirect.
      if (page.publishedVersionId) unpublishPage(ctx, actor, s.pageId, s.redirect_to, 'Undo of undo unpublish_page.')
      return
    }

    if (page.publishedVersionId && page.publishedVersionId !== s.beforePublishedVersionId) {
      throw new AppError('conflict', 'Cannot undo this unpublish: the page was published again since.', undefined, {
        conflicts: [page.title],
      })
    }

    // Clear or restore the unpublish redirect before / beside republish (publish also drops fromPath = page.path).
    removeUnpublishRedirect(ctx, s)

    if (!page.publishedVersionId) {
      publishPage(ctx, actor, s.pageId, {
        versionId: s.beforePublishedVersionId,
        note: `Undo unpublish (restore ${s.beforePublishedVersionId}).`,
        basis: 'Undo of unpublish_page.',
      })
    }
  },
}
