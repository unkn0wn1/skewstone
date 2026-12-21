// Replacing a site-part draft, and putting the previous document back. No permission check.
import { newId } from '../../../shared/ids'
import { sameDraft } from '../../../shared/clone'
import type { FieldIssue } from '../../../shared/issues'
import { defaultSitePartDoc, migrateSitePartDoc, sitePartLinks, validateSitePartDoc, type FooterDoc, type HeaderDoc, type SitePartDoc, type SitePartKind } from '../../../shared/site-parts'
import { findPluginByPluginId } from '../../repos/plugins'
import { getPluginChromeRuntime } from '../plugins/runtime'
import { restingState, type WorkflowState } from '../../../shared/workflow'
import {
  findSitePart,
  insertDraftOp,
  latestUndoableDraftOp,
  markDraftOpUndone,
  otherActorDraftOp,
  listMenuKeys,
  pagesForLinks,
  pendingReviewId,
  updateSitePart,
  versionDoc,
  withdrawReview,
  type SitePartRow,
} from '../../repos/site-parts'
import { audit } from '../audit'
import { actorKey, inTx, iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import { saveDraftSnapshot } from '../versions'

export type { SitePartRow }

export function readSitePartDoc(ctx: ServiceCtx, part: SitePartRow, versionId: string | null = part.draftVersionId): SitePartDoc {
  const raw = versionId ? versionDoc(ctx.db, ctx.siteId, versionId) : null
  if (versionId && !raw) throw notFound('That version')
  const valid = validateSitePartDoc(part.kind, migrateSitePartDoc(part.kind, raw))
  return valid.ok ? valid.doc : defaultSitePartDoc(part.kind)
}

/** Links must point at pages that exist. Links to pages that are not live yet are a warning. */
export function sitePartChecks(ctx: ServiceCtx, kind: SitePartKind, doc: SitePartDoc): { blocking: FieldIssue[]; warnings: FieldIssue[] } {
  const links = sitePartLinks(kind, doc)
  const ids = [...new Set(links.flatMap((link) => (link.target.type === 'page' ? [link.target.pageId] : [])))]
  const found = new Map(pagesForLinks(ctx.db, ctx.siteId, ids).map((page) => [page.id, page]))
  const blocking: FieldIssue[] = []
  const warnings: FieldIssue[] = []
  for (const link of links) {
    if (link.target.type !== 'page') continue
    const page = found.get(link.target.pageId)
    if (!page || page.deletedAt) blocking.push({ path: link.path, message: `"${link.label}" links to a page that no longer exists.` })
    else if (!page.live) warnings.push({ path: link.path, message: `"${link.label}" links to a page that isn't live yet.` })
  }
  if (kind === 'menu' && (doc as { items: unknown[] }).items.length === 0) warnings.push({ path: 'items', message: 'This menu is empty.' })
  warnMissingMenus(ctx, kind, doc, warnings)
  warnChromePlugin(ctx, kind, doc, warnings)
  return { blocking, warnings }
}

/** A missing chrome plugin is a warning. The page still draws the built-in header or footer. */
function warnChromePlugin(ctx: ServiceCtx, kind: SitePartKind, doc: SitePartDoc, warnings: FieldIssue[]) {
  if (kind !== 'header' && kind !== 'footer') return
  const pluginId = (doc as HeaderDoc | FooterDoc).pluginId
  if (!pluginId) return
  const row = findPluginByPluginId(ctx.db, ctx.siteId, pluginId)
  const title = kind === 'header' ? 'Header' : 'Footer'
  const instead = `The built-in ${kind} will be used instead.`
  const warn = (message: string) => warnings.push({ path: 'pluginId', message })
  if (!row) {
    warn(`${title} plugin "${pluginId}" is not installed. ${instead}`)
    return
  }
  const slot = manifestSlot(row.manifestJson)
  if (slot !== kind) {
    warn(`Plugin "${pluginId}" is not a ${kind} plugin. ${instead}`)
    return
  }
  if (row.status === 'pending_owner') {
    warn(`${title} plugin "${pluginId}" is waiting for owner approval. ${instead}`)
    return
  }
  if (row.status === 'disabled') {
    const detail = row.statusMessage ? ` (${row.statusMessage})` : ''
    warn(`${title} plugin "${pluginId}" is turned off${detail}. ${instead}`)
    return
  }
  const runtime = getPluginChromeRuntime(pluginId, ctx.siteId)
  if (!runtime || runtime.slot !== kind) warn(`${title} plugin "${pluginId}" did not load. ${instead}`)
}

function manifestSlot(manifest: unknown): 'section' | 'header' | 'footer' {
  if (typeof manifest === 'object' && manifest !== null && !Array.isArray(manifest)) {
    const slot = (manifest as { slot?: unknown }).slot
    if (slot === 'header' || slot === 'footer' || slot === 'section') return slot
  }
  return 'section'
}

/** New menu references only. menuKey, linksMenuKey and legalMenuKey keep their old silence. */
function warnMissingMenus(ctx: ServiceCtx, kind: SitePartKind, doc: SitePartDoc, warnings: FieldIssue[]) {
  const keys = new Set(listMenuKeys(ctx.db, ctx.siteId))
  const missing = (key: string | null | undefined, path: string) => {
    if (key && !keys.has(key)) warnings.push({ path, message: `There is no menu called "${key}".` })
  }
  if (kind === 'header') missing((doc as HeaderDoc).utilityMenuKey, 'utilityMenuKey')
  if (kind === 'footer') (doc as FooterDoc).extraMenus?.forEach((row, i) => missing(row.key, `extraMenus.${i}.key`))
}

type DraftResult = { revision: number; doc: SitePartDoc; warnings: FieldIssue[]; reviewWithdrawn: boolean }

function requirePart(ctx: ServiceCtx, id: string): SitePartRow {
  const part = findSitePart(ctx.db, ctx.siteId, id)
  if (!part) throw notFound('That site part')
  return part
}

function refuseStale(ctx: ServiceCtx, id: string, part: SitePartRow, baseRevision: number, actor: ActingAs, current: SitePartDoc) {
  if (baseRevision > part.draftRevision) throw new AppError('conflict', 'Your copy is newer than the server. Reload.', undefined, { current: { revision: part.draftRevision, doc: current } })
  if (baseRevision < part.draftRevision && otherActorDraftOp(ctx.db, ctx.siteId, id, baseRevision, actorKey(actor))) {
    throw new AppError('conflict', 'Someone else changed this since you last saw it.', undefined, { current: { revision: part.draftRevision, doc: current } })
  }
}

function withdrawIfReviewing(ctx: ServiceCtx, part: SitePartRow, actor: ActingAs): WorkflowState {
  const pending = pendingReviewId(ctx.db, part.id)
  if (!pending) return part.workflowState
  withdrawReview(ctx.db, pending, iso(ctx))
  audit(ctx, actor, 'review.withdrawn', { type: 'review', id: pending }, { reason: 'draft_changed' })
  return restingState({ publishedVersionId: part.publishedVersionId, wasUnpublished: part.wasUnpublished })
}

export function writeSitePartDraft(ctx: ServiceCtx, actor: ActingAs, id: string, baseRevision: number, doc: unknown, opts: { undoOf?: string; auditAction?: string; reason?: string } = {}): DraftResult {
  return inTx(ctx, () => {
    const part = requirePart(ctx, id)
    if (part.workflowState === 'approved') throw new AppError('invalid_state', 'This is being published. Try again in a moment.')
    const current = readSitePartDoc(ctx, part)
    refuseStale(ctx, id, part, baseRevision, actor, current)
    const valid = validateSitePartDoc(part.kind, doc)
    if (!valid.ok) throw new AppError('validation_failed', valid.issues[0]!.message, valid.issues)
    const checks = sitePartChecks(ctx, part.kind, valid.doc)
    if (checks.blocking.length) throw new AppError('validation_failed', checks.blocking[0]!.message, checks.blocking)
    if (sameDraft(valid.doc, current)) return { revision: part.draftRevision, doc: current, warnings: checks.warnings, reviewWithdrawn: false }
    return commitDraft(ctx, actor, part, current, valid.doc, checks.warnings, opts)
  })
}

function commitDraft(ctx: ServiceCtx, actor: ActingAs, part: SitePartRow, current: SitePartDoc, doc: SitePartDoc, warnings: FieldIssue[], opts: { undoOf?: string; auditAction?: string; reason?: string }): DraftResult {
  const headId = saveDraftSnapshot(ctx, 'site_part', part.id, part.draftVersionId, doc, actor)
  const revision = part.draftRevision + 1
  const key = actorKey(actor)
  insertDraftOp(ctx.db, {
    id: newId('op', ctx.now().getTime()),
    siteId: ctx.siteId,
    targetType: 'site_part',
    targetId: part.id,
    revision,
    actorKey: key,
    userId: actor.id,
    aiSessionId: null,
    op: { op: 'replace', doc },
    inverse: { op: 'replace', doc: current },
    touches: ['part'],
    undoOf: opts.undoOf ?? null,
    createdAt: iso(ctx),
  })
  const state = part.workflowState === 'in_review' ? withdrawIfReviewing(ctx, part, actor) : part.workflowState
  updateSitePart(ctx.db, part.id, { draftVersionId: headId, draftRevision: revision, workflowState: state, updatedAt: iso(ctx) })
  audit(ctx, actor, opts.auditAction ?? 'site_part.edited', { type: 'site_part', id: part.id }, opts.reason ? { revision, reason: opts.reason } : { revision })
  return { revision, doc, warnings, reviewWithdrawn: state !== part.workflowState }
}

export function undoSitePartDraft(ctx: ServiceCtx, actor: ActingAs, id: string): DraftResult {
  return inTx(ctx, () => {
    const part = requirePart(ctx, id)
    const op = latestUndoableDraftOp(ctx.db, ctx.siteId, id)
    if (!op) throw new AppError('invalid_state', 'There is nothing to undo.')
    const inverse = op.inverse as { doc?: unknown }
    const result = writeSitePartDraft(ctx, actor, id, part.draftRevision, inverse.doc, { undoOf: op.id, auditAction: 'site_part.undo' })
    markDraftOpUndone(ctx.db, op.id, iso(ctx))
    return result
  })
}
