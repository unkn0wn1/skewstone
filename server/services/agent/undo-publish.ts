// Snapshot undo for publish_page and publish_site_part (ADR 0029).
// The snapshot is the prior live version, or not live. Undo puts that version back through the
// same publish path, or takes a first publish offline. A later publish blocks it.
// An owned open content change is publish_change: skipRecord so this publish does not also snapshot.
import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { requirePage } from '../pages'
import { takePageOffline, unpublishSitePart } from '../publish'
import { publishPage, publishSitePart } from '../publish-now'
import { requireSitePart } from '../site-parts'
import { inputId, openOwnedContentChange } from './changes'
import type { OperationUndo } from './undo'

type PublishSnap = {
  id: string
  beforePublishedVersionId: string | null
  afterVersionId?: string | null
}

function versionIdOf(result: unknown): string | null {
  const id = (result as { versionId?: unknown } | null)?.versionId
  return typeof id === 'string' ? id : null
}

function snap(input: unknown): PublishSnap {
  return input as PublishSnap
}

export const publishPageUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = inputId(input, ['pageId', 'page_id'])
    const page = requirePage(ctx, id)
    return { id, beforePublishedVersionId: page.publishedVersionId }
  },
  skipRecord: (ctx, input, principal) => openOwnedContentChange(ctx, principal, { type: 'page', id: inputId(input, ['pageId', 'page_id']) }) != null,
  after: (_ctx, _input, result, before) => ({ ...(before as PublishSnap), afterVersionId: versionIdOf(result) }),
  restore: (ctx, raw, actor) => {
    const s = snap(raw)
    const page = requirePage(ctx, s.id)
    // afterVersionId is the version this publish sealed. The job copies it onto publishedVersionId.
    // A different live version means a later publish won.
    if (s.afterVersionId && page.publishedVersionId && page.publishedVersionId !== s.afterVersionId) {
      throw new AppError('conflict', 'Cannot undo this page publish: the page was published again since.', undefined, { conflicts: [page.title] })
    }
    if (!s.beforePublishedVersionId) {
      takePageOffline(ctx, actor, s.id, 'Undo of publish_page.')
      return
    }
    publishPage(ctx, actor, s.id, {
      versionId: s.beforePublishedVersionId,
      note: `Undo page publish (restore ${s.beforePublishedVersionId}).`,
      basis: 'Undo of publish_page.',
    })
  },
}

export const publishSitePartUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = inputId(input, ['sitePartId', 'site_part_id'])
    const part = requireSitePart(ctx, id)
    return { id, beforePublishedVersionId: part.publishedVersionId }
  },
  skipRecord: (ctx, input, principal) =>
    openOwnedContentChange(ctx, principal, { type: 'site_part', id: inputId(input, ['sitePartId', 'site_part_id']) }) != null,
  after: (_ctx, _input, result, before) => ({ ...(before as PublishSnap), afterVersionId: versionIdOf(result) }),
  restore: (ctx, raw, actor) => {
    const s = snap(raw)
    const part = requireSitePart(ctx, s.id)
    if (s.afterVersionId && part.publishedVersionId && part.publishedVersionId !== s.afterVersionId) {
      throw new AppError('conflict', 'Cannot undo this site part publish: it was published again since.', undefined, { conflicts: [part.label] })
    }
    if (!s.beforePublishedVersionId) {
      unpublishSitePart(ctx, actor, s.id, 'Undo of publish_site_part.')
      return
    }
    publishSitePart(ctx, actor, s.id, {
      versionId: s.beforePublishedVersionId,
      note: `Undo site part publish (restore ${s.beforePublishedVersionId}).`,
      basis: 'Undo of publish_site_part.',
    })
  },
}
