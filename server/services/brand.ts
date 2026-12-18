// Brand pack: one per site, draft and published versions, submitted like pages. Admins only.
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm'
import { newId } from '../../shared/ids'
import { can } from '../../shared/roles'
import { BRAND_EDIT_REFUSAL } from './policy/authorise'
import { brandContrastChecks, defaultBrandDoc, migrateBrandDoc, validateBrandDoc, type BrandDoc } from '../../shared/brand'
import { canPublish, restingState } from '../../shared/workflow'
import { brandPacks, draftOps, reviews, versions } from '../db/schema'
import { audit } from './audit'
import { sameDraft } from '../../shared/clone'
import { actorKey, inTx, iso, type ActingAs, type ServiceCtx } from './context'
import { AppError, forbidden, notFound } from './errors'
import { getVersionRow, insertVersion, saveDraftSnapshot } from './versions'

export type BrandRow = typeof brandPacks.$inferSelect

function requireActorCanEdit(actor: ActingAs) {
  if (!can(actor, 'brand.edit')) throw forbidden(BRAND_EDIT_REFUSAL)
}

export function readBrandDoc(ctx: ServiceCtx, pack: BrandRow, versionId: string | null = pack.draftVersionId): BrandDoc {
  const raw = versionId ? getVersionRow(ctx, versionId).doc : null
  const valid = validateBrandDoc(migrateBrandDoc(kindless(raw)))
  return valid.ok ? valid.doc : defaultBrandDoc()
}

/** The draft brand when it is not the published one. Does not create a pack. */
export function unpublishedBrand(ctx: ServiceCtx): BrandDoc | null {
  const pack = ctx.db.select().from(brandPacks).where(eq(brandPacks.siteId, ctx.siteId)).get()
  if (!pack?.draftVersionId || pack.draftVersionId === pack.publishedVersionId) return null
  return readBrandDoc(ctx, pack)
}

function kindless(raw: unknown): unknown {
  return raw
}

/** Get the site's brand pack, creating a default draft if this site has none yet. */
export function getOrCreateBrand(ctx: ServiceCtx): BrandRow {
  const existing = ctx.db.select().from(brandPacks).where(eq(brandPacks.siteId, ctx.siteId)).get()
  if (existing) return existing
  return inTx(ctx, () => {
    const again = ctx.db.select().from(brandPacks).where(eq(brandPacks.siteId, ctx.siteId)).get()
    if (again) return again
    const id = newId('brand', ctx.now().getTime())
    const now = iso(ctx)
    ctx.db.insert(brandPacks).values({ id, siteId: ctx.siteId, createdAt: now, updatedAt: now }).run()
    const versionId = insertVersion(ctx, 'brand', id, defaultBrandDoc(), { id: 'system', role: 'admin', isOperator: false }, 'created', true, 'Starting brand pack')
    ctx.db.update(brandPacks).set({ draftVersionId: versionId }).where(eq(brandPacks.id, id)).run()
    return ctx.db.select().from(brandPacks).where(eq(brandPacks.id, id)).get()!
  })
}

export function getBrand(ctx: ServiceCtx) {
  const pack = getOrCreateBrand(ctx)
  const doc = readBrandDoc(ctx, pack)
  const review = ctx.db.select().from(reviews).where(and(eq(reviews.targetType, 'brand'), eq(reviews.targetId, pack.id), eq(reviews.state, 'pending'))).get()
  return { pack, doc, revision: pack.draftRevision, review: review ?? null, checks: brandContrastChecks(doc) }
}

export function listBrandVersions(ctx: ServiceCtx) {
  const pack = getOrCreateBrand(ctx)
  return ctx.db
    .select({ id: versions.id, number: versions.number, kind: versions.kind, summary: versions.summary, authorId: versions.authorId, sealed: versions.sealed, createdAt: versions.createdAt, updatedAt: versions.updatedAt })
    .from(versions)
    .where(and(eq(versions.targetType, 'brand'), eq(versions.targetId, pack.id)))
    .orderBy(desc(versions.number))
    .all()
}

function withdrawPending(ctx: ServiceCtx, pack: BrandRow, actor: ActingAs) {
  const pending = ctx.db.select().from(reviews).where(and(eq(reviews.targetType, 'brand'), eq(reviews.targetId, pack.id), eq(reviews.state, 'pending'))).get()
  if (!pending) return pack.workflowState
  ctx.db.update(reviews).set({ state: 'withdrawn', decidedAt: iso(ctx) }).where(eq(reviews.id, pending.id)).run()
  audit(ctx, actor, 'review.withdrawn', { type: 'brand', id: pending.id }, { reason: 'draft_changed' })
  return restingState({ publishedVersionId: pack.publishedVersionId, wasUnpublished: pack.wasUnpublished })
}

/** Direct callers (kits, scripts, tests) keep the role check. invoke() authorises first and calls writeBrandDraft. */
export function editBrand(ctx: ServiceCtx, actor: ActingAs, baseRevision: number, doc: unknown) {
  requireActorCanEdit(actor)
  return writeBrandDraft(ctx, actor, baseRevision, doc)
}

export function writeBrandDraft(ctx: ServiceCtx, actor: ActingAs, baseRevision: number, doc: unknown, opts: { undoOf?: string; auditAction?: string; reason?: string } = {}) {
  return inTx(ctx, () => {
    const pack = getOrCreateBrand(ctx)
    if (pack.workflowState === 'approved') throw new AppError('invalid_state', 'This is being published. Try again in a moment.')
    const current = readBrandDoc(ctx, pack)
    const key = actorKey(actor)
    if (baseRevision > pack.draftRevision) throw new AppError('conflict', 'Your copy is newer than the server. Reload.', undefined, { current: { revision: pack.draftRevision, doc: current } })
    if (baseRevision < pack.draftRevision) {
      const others = ctx.db
        .select({ id: draftOps.id })
        .from(draftOps)
        .where(and(eq(draftOps.targetType, 'brand'), eq(draftOps.targetId, pack.id), gt(draftOps.revision, baseRevision), ne(draftOps.actorKey, key)))
        .get()
      if (others) throw new AppError('conflict', 'Someone else changed this since you last saw it.', undefined, { current: { revision: pack.draftRevision, doc: current } })
    }
    const valid = validateBrandDoc(doc)
    if (!valid.ok) throw new AppError('validation_failed', valid.issues[0]!.message, valid.issues)
    const checks = brandContrastChecks(valid.doc)
    if (sameDraft(valid.doc, current)) {
      return { revision: pack.draftRevision, doc: current, warnings: checks.warnings, reviewWithdrawn: false }
    }
    const headId = saveDraftSnapshot(ctx, 'brand', pack.id, pack.draftVersionId, valid.doc, actor)
    const revision = pack.draftRevision + 1
    ctx.db
      .insert(draftOps)
      .values({ id: newId('op', ctx.now().getTime()), siteId: ctx.siteId, targetType: 'brand', targetId: pack.id, revision, actorKey: key, userId: actor.id, aiSessionId: null, op: { op: 'replace', doc: valid.doc }, inverse: { op: 'replace', doc: current }, touches: ['brand'], undoOf: opts.undoOf ?? null, createdAt: iso(ctx) })
      .run()
    const state = pack.workflowState === 'in_review' ? withdrawPending(ctx, pack, actor) : pack.workflowState
    ctx.db.update(brandPacks).set({ draftVersionId: headId, draftRevision: revision, workflowState: state, updatedAt: iso(ctx) }).where(eq(brandPacks.id, pack.id)).run()
    const details: Record<string, unknown> = { revision }
    if ((valid.doc.customCss ?? '') !== (current.customCss ?? '')) details.customCss = true
    if (opts.reason) details.reason = opts.reason
    audit(ctx, actor, opts.auditAction ?? 'brand.edited', { type: 'brand', id: pack.id }, details)
    return { revision, doc: valid.doc, warnings: checks.warnings, reviewWithdrawn: state !== pack.workflowState }
  })
}

/** Put back the previous draft. The same undo for edit_brand and replace_brand. */
export function undoBrandDraft(ctx: ServiceCtx, actor: ActingAs) {
  return inTx(ctx, () => {
    const pack = getOrCreateBrand(ctx)
    const op = ctx.db
      .select()
      .from(draftOps)
      .where(and(eq(draftOps.siteId, ctx.siteId), eq(draftOps.targetType, 'brand'), eq(draftOps.targetId, pack.id), isNull(draftOps.undoneAt), isNull(draftOps.undoOf)))
      .orderBy(desc(draftOps.revision))
      .get()
    if (!op) throw new AppError('invalid_state', 'There is nothing to undo.')
    const inverse = op.inverse as { doc?: unknown }
    const result = writeBrandDraft(ctx, actor, pack.draftRevision, inverse.doc, { undoOf: op.id, auditAction: 'brand.undo' })
    ctx.db.update(draftOps).set({ undoneAt: iso(ctx) }).where(eq(draftOps.id, op.id)).run()
    return result
  })
}

export function sealBrandForPublish(ctx: ServiceCtx, _actor: ActingAs) {
  const pack = getOrCreateBrand(ctx)
  if (!canPublish(pack.workflowState)) throw new AppError('invalid_state', 'This is being published. Try again in a moment.')
  if (pack.draftVersionId === pack.publishedVersionId) throw new AppError('invalid_state', 'There are no changes to publish. To re-render the live site, use Rebuild site in Settings, Publishing (rebuild_site for an agent).')
  const doc = readBrandDoc(ctx, pack)
  const checks = brandContrastChecks(doc)
  const head = getVersionRow(ctx, pack.draftVersionId!)
  const summary = pack.publishedVersionId ? 'Changed the brand and design' : 'New brand and design'
  let versionId = head.id
  if (!head.sealed) ctx.db.update(versions).set({ sealed: true, kind: 'submitted', summary, updatedAt: iso(ctx) }).where(eq(versions.id, head.id)).run()
  else {
    versionId = insertVersion(ctx, 'brand', pack.id, doc, _actor, 'submitted', true, summary)
    ctx.db.update(brandPacks).set({ draftVersionId: versionId }).where(eq(brandPacks.id, pack.id)).run()
  }
  return { versionId, summary, warnings: checks.warnings }
}
