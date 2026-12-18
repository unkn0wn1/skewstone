// Publishing (ADR 0005, amended 2 Dec 2026). Access is the only rule: whoever can edit a thing can publish it.
// There is no approver and no separate publish right. A person, the AI assistant and an agent token all come through
// here with the same kind of actor (the user's own), and are held to the same `can` check. The audit log records who
// published and how (`via`: human, ai or token). Nothing here looks at who or what is calling.
import { can, type Action } from '../../shared/roles'
import { defaultSitePartDoc } from '../../shared/site-parts'
import { canPublish } from '../../shared/workflow'
import { assertHasAddress } from './address'
import { getOrCreateBrand, sealBrandForPublish } from './brand'
import { inTx, type ActingAs, type ServiceCtx } from './context'
import { AppError, forbidden, notFound } from './errors'
import { requirePage } from './pages'
import { queuePublish, sealPageForPublish } from './reviews'
import { assertMayStartSitePartWrite, assertMayWriteSitePart } from './policy/site-part-write'
import { requireSitePart, sealSitePartForPublish } from './site-parts'
import { readSitePartDoc } from './site-parts/draft'
import { sealTemplateForPublish } from './templates'
import { getVersionRow } from './versions'

export interface PublishHow {
  note?: string
  overrideReason?: string
  /** Why this publish happened, for the record (for example an admin's undo of an agent change). */
  basis?: string
  /**
   * Put this already-sealed version live instead of sealing the current draft.
   * Used by undo that restores a prior live version without publishing unpublished draft edits.
   */
  versionId?: string
}

function require(actor: ActingAs, action: Action) {
  if (!can(actor, action)) throw forbidden()
}

export function publishPage(ctx: ServiceCtx, actor: ActingAs, pageId: string, how: PublishHow = {}) {
  require(actor, 'page.edit')
  return inTx(ctx, () => {
    if (how.versionId) {
      const page = requirePage(ctx, pageId)
      if (!canPublish(page.workflowState)) throw new AppError('invalid_state', 'This page is being published. Try again in a moment.')
      assertHasAddress(page)
      const version = getVersionRow(ctx, how.versionId)
      if (version.targetType !== 'page' || version.targetId !== pageId) throw notFound('That version')
      if (!version.sealed) throw new AppError('invalid_state', 'That version is not sealed.')
      const summary = how.note ?? `Restore sealed version ${how.versionId}.`
      return queuePublish(ctx, actor, {
        type: 'page',
        id: pageId,
        versionId: how.versionId,
        summary,
        note: how.note,
        overrideReason: how.overrideReason,
        basis: how.basis,
      })
    }
    const sealed = sealPageForPublish(ctx, actor, pageId, { overrideReason: how.overrideReason })
    return queuePublish(ctx, actor, { type: 'page', id: pageId, ...sealed, note: how.note, overrideReason: how.overrideReason, basis: how.basis })
  })
}

export function publishSitePart(ctx: ServiceCtx, actor: ActingAs, id: string, how: PublishHow = {}) {
  assertMayStartSitePartWrite(actor)
  return inTx(ctx, () => {
    const part = requireSitePart(ctx, id)
    const live = part.publishedVersionId ? readSitePartDoc(ctx, part, part.publishedVersionId) : defaultSitePartDoc(part.kind)
    if (how.versionId) {
      if (!canPublish(part.workflowState)) throw new AppError('invalid_state', 'This is being published. Try again in a moment.')
      const version = getVersionRow(ctx, how.versionId)
      if (version.targetType !== 'site_part' || version.targetId !== id) throw notFound('That version')
      if (!version.sealed) throw new AppError('invalid_state', 'That version is not sealed.')
      assertMayWriteSitePart(actor, part.kind, live, readSitePartDoc(ctx, part, how.versionId))
      const summary = how.note ?? `Restore sealed version ${how.versionId}.`
      return queuePublish(ctx, actor, { type: 'site_part', id, versionId: how.versionId, summary, note: how.note, basis: how.basis })
    }
    assertMayWriteSitePart(actor, part.kind, live, readSitePartDoc(ctx, part))
    const sealed = sealSitePartForPublish(ctx, actor, id)
    return queuePublish(ctx, actor, { type: 'site_part', id, ...sealed, note: how.note, basis: how.basis })
  })
}

export function publishBrand(ctx: ServiceCtx, actor: ActingAs, how: PublishHow = {}) {
  require(actor, 'brand.edit')
  return inTx(ctx, () => {
    const pack = getOrCreateBrand(ctx)
    const sealed = sealBrandForPublish(ctx, actor)
    return queuePublish(ctx, actor, { type: 'brand', id: pack.id, ...sealed, note: how.note, basis: how.basis })
  })
}

export function publishTemplate(ctx: ServiceCtx, actor: ActingAs, id: string, how: PublishHow = {}) {
  require(actor, 'template.edit')
  return inTx(ctx, () => {
    const sealed = sealTemplateForPublish(ctx, actor, id, { overrideReason: how.overrideReason })
    return queuePublish(ctx, actor, { type: 'template', id, ...sealed, note: how.note, overrideReason: how.overrideReason, basis: how.basis })
  })
}
