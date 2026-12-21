// Self-verification for drafts: run_checks + preview_screenshot (shared by agent gateway and chat).
import { and, eq } from 'drizzle-orm'
import { can, type Action } from '../../../shared/roles'
import { aiSessions } from '../../db/schema'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'
import type { ChangePreviewOverlay } from '../draft-preview'
import { getPage, requirePage } from '../pages'
import { pageForPhotograph, renderSessionPreview, type PreviewResult } from '../preview'
import { requireSitePart } from '../site-parts'
import { checksFor } from '../reviews'
import { changeTargets, requireOwnChange, type ChangeRow } from './changes'
import { resolvePage } from './gateway'
import type { SignedInAgent } from './tokens'
import type { Principal } from './principal'

function sessionTarget(ctx: ServiceCtx, actor: ActingAs, sessionId: string) {
  const s = ctx.db.select().from(aiSessions).where(and(eq(aiSessions.id, sessionId), eq(aiSessions.siteId, ctx.siteId))).get()
  if (!s || s.userId !== actor.id) throw notFound('That assistant session')
  return s
}

export type SelfVerifyTarget =
  | { kind: 'page'; pageId: string }
  | { kind: 'template'; templateId: string }
  | { kind: 'brand'; brandId: string }

function needRead(actor: ActingAs, action: Action, what: string) {
  if (!can(actor, action)) throw forbidden(`Your role may not ${what}.`)
}

/** A change whose drafts are a header, a footer, or both, and nothing else. */
function headerOrFooterOnly(row: ChangeRow): boolean {
  const targets = changeTargets(row)
  return targets.length > 0 && targets.every((t) => t.type === 'site_part' && (t.partKind === 'header' || t.partKind === 'footer'))
}

function homeOrFirstPage(ctx: ServiceCtx): string {
  const page = pageForPhotograph(ctx)
  if (!page) throw new AppError('invalid_state', 'This site has no page to photograph.')
  return page.id
}

/**
 * The page a change photograph draws. A header or footer change, with no page drafts, uses `/`
 * (or the first page) unless the caller names a page. That named page need not be in the change.
 */
function resolveChangeTarget(
  ctx: ServiceCtx,
  actor: ActingAs,
  row: ChangeRow,
  input: { page_id?: string; path?: string },
  sitePartBackdrop: boolean,
): { target: SelfVerifyTarget; change: ChangeRow } {
  const pages = changeTargets(row).filter((t) => t.type === 'page')
  const backdrop = sitePartBackdrop && headerOrFooterOnly(row)
  if (input.page_id || input.path) {
    const page = resolvePage(ctx, { page_id: input.page_id, path: input.path })
    if (!backdrop && !pages.some((t) => t.id === page.id)) {
      throw new AppError('validation_failed', `Page ${page.path} is not part of change ${row.id}.`, [{ path: 'page_id', message: 'Not in this change.' }])
    }
    needRead(actor, 'page.read', 'read this draft')
    return { target: { kind: 'page', pageId: page.id }, change: row }
  }
  if (!pages.length) {
    if (!backdrop) throw new AppError('invalid_state', 'This change has no page drafts to check. Edit a page first, or pass a page_id.')
    needRead(actor, 'page.read', 'read this draft')
    return { target: { kind: 'page', pageId: homeOrFirstPage(ctx) }, change: row }
  }
  needRead(actor, 'page.read', 'read this draft')
  return { target: { kind: 'page', pageId: pages[0]!.id }, change: row }
}

export function resolveSelfVerifyTarget(
  ctx: ServiceCtx,
  actor: ActingAs,
  input: { change_id?: string; page_id?: string; path?: string },
  opts: { agent?: SignedInAgent; sessionId?: string; sitePartBackdrop?: boolean } = {},
): { target: SelfVerifyTarget; change?: ChangeRow } {
  if (input.change_id) {
    if (!opts.agent) throw new AppError('validation_failed', 'change_id is for agent tokens. Pass page_id or path, or call from a chat session.')
    const row = requireOwnChange(ctx, opts.agent, input.change_id)
    return resolveChangeTarget(ctx, actor, row, input, opts.sitePartBackdrop === true)
  }

  if (input.page_id || input.path) {
    const page = resolvePage(ctx, { page_id: input.page_id, path: input.path })
    needRead(actor, 'page.read', 'read this draft')
    return { target: { kind: 'page', pageId: page.id } }
  }

  if (opts.sessionId) {
    const session = sessionTarget(ctx, actor, opts.sessionId)
    if (session.targetType === 'page') {
      needRead(actor, 'page.read', 'read this draft')
      return { target: { kind: 'page', pageId: session.targetId } }
    }
    if (session.targetType === 'template') {
      needRead(actor, 'template.read', 'read this page type')
      return { target: { kind: 'template', templateId: session.targetId } }
    }
    if (session.targetType === 'brand') {
      needRead(actor, 'page.read', 'read the brand')
      return { target: { kind: 'brand', brandId: session.targetId } }
    }
    throw new AppError('validation_failed', 'This chat task has nothing to preview or check.')
  }

  throw new AppError('validation_failed', 'Give change_id, or a page (page_id or path).', [{ path: 'change_id', message: 'Needed (or page_id/path).' }])
}

export function runChecksForTarget(ctx: ServiceCtx, target: SelfVerifyTarget) {
  if (target.kind !== 'page') {
    throw new AppError('validation_failed', 'run_checks works on a page draft. Use a page task or pass a page in the change.')
  }
  const { page, doc } = getPage(ctx, target.pageId)
  const checks = checksFor(ctx, page.template, doc)
  return {
    page_id: page.id,
    path: page.path,
    blocking: checks.blocking,
    warnings: checks.warnings,
  }
}

/** All page targets in a change (for agent run_checks without a single page filter). */
export function runChecksForChange(ctx: ServiceCtx, agent: SignedInAgent, changeId: string) {
  const row = requireOwnChange(ctx, agent, changeId)
  needRead(agent.actor, 'page.read', 'read this draft')
  const pages = changeTargets(row).filter((t) => t.type === 'page')
  if (!pages.length) {
    throw new AppError('invalid_state', 'This change has no page drafts to check. Edit a page first.')
  }
  const results = pages.map((t) => runChecksForTarget(ctx, { kind: 'page', pageId: t.id }))
  return {
    change_id: row.id,
    pages: results,
    blocking: results.flatMap((r) => r.blocking.map((i) => ({ ...i, path: `${r.path}: ${i.path}` }))),
    warnings: results.flatMap((r) => r.warnings.map((i) => ({ ...i, path: `${r.path}: ${i.path}` }))),
  }
}

/** Current draft of every page and site part in the change, so the photograph matches a publish of that change. */
function overlayForChange(ctx: ServiceCtx, row: ChangeRow): ChangePreviewOverlay {
  const overlay: ChangePreviewOverlay = { pages: {}, siteParts: {} }
  for (const target of changeTargets(row)) {
    if (target.type === 'page') {
      const page = requirePage(ctx, target.id)
      if (page.draftVersionId) overlay.pages[page.id] = { versionId: page.draftVersionId, path: page.path }
    } else {
      const part = requireSitePart(ctx, target.id)
      if (part.draftVersionId) overlay.siteParts[part.id] = part.draftVersionId
    }
  }
  return overlay
}

export async function previewScreenshotForTarget(
  ctx: ServiceCtx,
  target: SelfVerifyTarget,
  args: Record<string, unknown>,
  opts: { filesDir?: string; previewId?: string; overlay?: ChangePreviewOverlay } = {},
): Promise<PreviewResult> {
  const session = {
    id: opts.previewId ?? (target.kind === 'page' ? target.pageId : target.kind === 'template' ? target.templateId : target.brandId),
    taskType: 'self_verify',
    targetType: target.kind === 'page' ? ('page' as const) : target.kind === 'template' ? ('template' as const) : ('brand' as const),
    targetId: target.kind === 'page' ? target.pageId : target.kind === 'template' ? target.templateId : target.brandId,
  }
  // Touch page so missing ids fail early with not_found.
  if (target.kind === 'page') requirePage(ctx, target.pageId)
  return renderSessionPreview(ctx, session, args, { filesDir: opts.filesDir ?? ctx.filesDir, overlay: opts.overlay })
}

export function runChecksFromPrincipal(ctx: ServiceCtx, principal: Principal, input: { change_id?: string; page_id?: string; path?: string }, agent?: SignedInAgent) {
  // Whole change when change_id alone (agent self-check loop).
  if (input.change_id && !input.page_id && !input.path && agent) {
    return runChecksForChange(ctx, agent, input.change_id)
  }
  const { target, change } = resolveSelfVerifyTarget(ctx, principal.actor, input, { agent, sessionId: principal.sessionId })
  const result = runChecksForTarget(ctx, target)
  return change ? { change_id: change.id, ...result } : result
}

export async function previewScreenshotFromPrincipal(
  ctx: ServiceCtx,
  principal: Principal,
  input: { change_id?: string; page_id?: string; path?: string; device?: string; width?: number; widths?: number[] },
  agent?: SignedInAgent,
) {
  const { target, change } = resolveSelfVerifyTarget(ctx, principal.actor, input, { agent, sessionId: principal.sessionId, sitePartBackdrop: true })
  const { change_id: _c, page_id: _p, path: _path, ...previewArgs } = input
  const result = await previewScreenshotForTarget(ctx, target, previewArgs, {
    filesDir: ctx.filesDir,
    previewId: principal.sessionId ?? principal.tokenId ?? (change?.id ?? undefined),
    overlay: change ? overlayForChange(ctx, change) : undefined,
  })
  return change ? { change_id: change.id, ...result } : result
}
