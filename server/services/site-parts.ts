// Site parts (header, footer, menus, banner): drafts edited by hand, versions, submit for approval.
// Approval and publishing go through the same reviews and publish job as pages.
// See docs/04-gui.md#site-parts-menus and docs/14-api.md#site-parts-templates-brand.
import { and, desc, eq } from 'drizzle-orm'
import { newId } from '../../shared/ids'
import { can } from '../../shared/roles'
import { defaultSitePartDoc, sitePartLinks, validateSitePartDoc, type SitePartKind } from '../../shared/site-parts'
import { canPublish } from '../../shared/workflow'
import { reviews, siteParts, versions } from '../db/schema'
import { audit } from './audit'
import { inTx, iso, type ActingAs, type ServiceCtx } from './context'
import { AppError, forbidden, notFound } from './errors'
import { insertVersion, getVersionRow } from './versions'
import { assertMayStartSitePartWrite, assertMayWriteSitePart } from './policy/site-part-write'
import { readSitePartDoc, sitePartChecks, writeSitePartDraft } from './site-parts/draft'

export { readSitePartDoc, sitePartChecks }

export type SitePartRow = typeof siteParts.$inferSelect

const SYSTEM: ActingAs = { id: 'system', role: 'admin', isOperator: false }

export function requireSitePart(ctx: ServiceCtx, id: string): SitePartRow {
  const part = ctx.db.select().from(siteParts).where(and(eq(siteParts.id, id), eq(siteParts.siteId, ctx.siteId))).get()
  if (!part) throw notFound('That site part')
  return part
}

export function listSiteParts(ctx: ServiceCtx) {
  return ctx.db
    .select({ id: siteParts.id, kind: siteParts.kind, key: siteParts.key, label: siteParts.label, state: siteParts.workflowState, publishedVersionId: siteParts.publishedVersionId, draftVersionId: siteParts.draftVersionId, updatedAt: siteParts.updatedAt })
    .from(siteParts)
    .where(eq(siteParts.siteId, ctx.siteId))
    .all()
    .map(({ publishedVersionId, draftVersionId, ...p }) => ({ ...p, isLive: !!publishedVersionId, hasUnpublishedChanges: !!publishedVersionId && publishedVersionId !== draftVersionId }))
}

const PART_ORDER = ['header', 'banner', 'footer', 'menu'] as const

/** Site parts whose draft is not the published version, so a page preview can draw them. */
export function unpublishedSitePartVersions(ctx: ServiceCtx): { id: string; versionId: string; name: string }[] {
  return ctx.db
    .select()
    .from(siteParts)
    .where(eq(siteParts.siteId, ctx.siteId))
    .all()
    .flatMap((part) => {
      if (!part.draftVersionId || part.draftVersionId === part.publishedVersionId) return []
      return [{ id: part.id, versionId: part.draftVersionId, name: part.kind === 'menu' ? part.label : part.kind, kind: part.kind }]
    })
    .sort((a, b) => PART_ORDER.indexOf(a.kind) - PART_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name))
    .map(({ id, versionId, name }) => ({ id, versionId, name }))
}

/**
 * Create a site part with an empty starting document (setup and seeds). With live, the starting document is live
 * at once (the starter menu and footer, so a new site's first publish has them; Spencer, 21 Nov 2026).
 */
export function createSitePart(ctx: ServiceCtx, kind: SitePartKind, key: string, label: string, actor: ActingAs = SYSTEM, opts: { live?: boolean } = {}): string {
  return inTx(ctx, () => {
    const id = newId('sitePart', ctx.now().getTime())
    ctx.db.insert(siteParts).values({ id, siteId: ctx.siteId, kind, key, label, createdAt: iso(ctx), updatedAt: iso(ctx) }).run()
    const versionId = insertVersion(ctx, 'site_part', id, defaultSitePartDoc(kind), actor, 'created', true)
    ctx.db.update(siteParts).set(opts.live ? { draftVersionId: versionId, publishedVersionId: versionId, workflowState: 'published' } : { draftVersionId: versionId }).where(eq(siteParts.id, id)).run()
    return id
  })
}

const SINGLETON_LABEL = { header: 'Header', footer: 'Footer' } as const

/**
 * A new site part from the builder or an agent. Header and footer are one each per site.
 * A menu or banner starts empty (a banner starts switched off) and is not live until it is approved,
 * so creating one never changes the published site. The same `sitePart.edit` check applies to a person and an agent.
 */
export function addSitePart(ctx: ServiceCtx, actor: ActingAs, input: { kind: SitePartKind; label?: string }): { id: string; key: string } {
  if (!can(actor, 'sitePart.edit')) throw forbidden('You can\'t add site parts.')
  const trimmed = input.label?.trim() ?? ''
  if (input.kind === 'header' || input.kind === 'footer') {
    const existing = ctx.db.select({ id: siteParts.id }).from(siteParts).where(and(eq(siteParts.siteId, ctx.siteId), eq(siteParts.kind, input.kind))).get()
    if (existing) throw new AppError('conflict', `This site already has a ${input.kind}.`)
    const label = trimmed || SINGLETON_LABEL[input.kind]
    const key = input.kind
    const id = createSitePart(ctx, input.kind, key, label, actor)
    audit(ctx, actor, 'site_part.created', { type: 'site_part', id }, { kind: input.kind, key })
    return { id, key }
  }
  if (!trimmed) throw new AppError('validation_failed', 'Give it a name.', [{ path: 'label', message: 'Give it a name.' }])
  const taken = new Set(ctx.db.select({ key: siteParts.key, kind: siteParts.kind }).from(siteParts).where(eq(siteParts.siteId, ctx.siteId)).all().filter((p) => p.kind === input.kind).map((p) => p.key))
  const base = input.kind === 'banner' ? 'main' : trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'menu'
  let key = base
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`
  const id = createSitePart(ctx, input.kind, key, trimmed, actor)
  audit(ctx, actor, 'site_part.created', { type: 'site_part', id }, { kind: input.kind, key })
  return { id, key }
}

export function getSitePart(ctx: ServiceCtx, id: string) {
  const part = requireSitePart(ctx, id)
  const doc = readSitePartDoc(ctx, part)
  const review = ctx.db.select().from(reviews).where(and(eq(reviews.targetType, 'site_part'), eq(reviews.targetId, id), eq(reviews.state, 'pending'))).get()
  return { part, doc, revision: part.draftRevision, review: review ?? null, checks: sitePartChecks(ctx, part.kind, doc) }
}

/**
 * Direct callers (kits, scripts, the agent gateway) keep this check. invoke() authorises first and calls the draft writer.
 * A content-only change needs sitePart.content. A change to the look needs sitePart.edit.
 */
export function editSitePart(ctx: ServiceCtx, actor: ActingAs, id: string, baseRevision: number, doc: unknown) {
  assertMayStartSitePartWrite(actor)
  const part = requireSitePart(ctx, id)
  const before = readSitePartDoc(ctx, part)
  const valid = validateSitePartDoc(part.kind, doc)
  if (valid.ok) assertMayWriteSitePart(actor, part.kind, before, valid.doc)
  return writeSitePartDraft(ctx, actor, id, baseRevision, doc)
}

export function listSitePartVersions(ctx: ServiceCtx, id: string) {
  requireSitePart(ctx, id)
  return ctx.db
    .select({ id: versions.id, number: versions.number, kind: versions.kind, summary: versions.summary, authorId: versions.authorId, sealed: versions.sealed, createdAt: versions.createdAt, updatedAt: versions.updatedAt })
    .from(versions)
    .where(and(eq(versions.targetType, 'site_part'), eq(versions.targetId, id)))
    .orderBy(desc(versions.number))
    .all()
}

/** Seal the current draft so it can be published. Callers must already have checked sitePart.edit. */
export function sealSitePartForPublish(ctx: ServiceCtx, actor: ActingAs, id: string) {
  const part = requireSitePart(ctx, id)
  if (!canPublish(part.workflowState)) throw new AppError('invalid_state', 'This is being published. Try again in a moment.')
  if (part.draftVersionId === part.publishedVersionId) throw new AppError('invalid_state', 'There are no changes to publish.')
  const doc = readSitePartDoc(ctx, part)
  const checks = sitePartChecks(ctx, part.kind, doc)
  if (checks.blocking.length) throw new AppError('validation_failed', 'Fix these before publishing.', checks.blocking, { warnings: checks.warnings })
  const head = getVersionRow(ctx, part.draftVersionId!)
  const summary = part.publishedVersionId ? `Changed the ${part.label.toLowerCase()}` : `New ${part.label.toLowerCase()}`
  let versionId = head.id
  if (!head.sealed) ctx.db.update(versions).set({ sealed: true, kind: 'submitted', summary, updatedAt: iso(ctx) }).where(eq(versions.id, head.id)).run()
  else {
    versionId = insertVersion(ctx, 'site_part', id, doc, actor, 'submitted', true, summary)
    ctx.db.update(siteParts).set({ draftVersionId: versionId }).where(eq(siteParts.id, id)).run()
  }
  return { versionId, summary, warnings: checks.warnings }
}

/** Labels of site parts (draft or live) that link to a page. Used to stop binning a page a menu still needs. */
export function sitePartsLinkingTo(ctx: ServiceCtx, pageId: string): string[] {
  const out: string[] = []
  for (const part of ctx.db.select().from(siteParts).where(eq(siteParts.siteId, ctx.siteId)).all()) {
    for (const versionId of new Set([part.draftVersionId, part.publishedVersionId])) {
      if (!versionId) continue
      if (sitePartLinks(part.kind, readSitePartDoc(ctx, part, versionId)).some((l) => l.target.type === 'page' && l.target.pageId === pageId)) {
        out.push(part.label)
        break
      }
    }
  }
  return out
}

/**
 * Make a starter part live if nobody has touched it since setup: never published and still on its one starting
 * version. Used when setup runs again on a site made before starters went live. Returns whether it did.
 */
export function publishUntouchedStarterPart(ctx: ServiceCtx, id: string): boolean {
  return inTx(ctx, () => {
    const part = requireSitePart(ctx, id)
    if (part.publishedVersionId || !part.draftVersionId || part.workflowState !== 'draft') return false
    const count = ctx.db.select({ id: versions.id }).from(versions).where(and(eq(versions.targetType, 'site_part'), eq(versions.targetId, id))).all().length
    if (count !== 1) return false
    ctx.db.update(siteParts).set({ publishedVersionId: part.draftVersionId, workflowState: 'published', updatedAt: iso(ctx) }).where(eq(siteParts.id, id)).run()
    return true
  })
}
