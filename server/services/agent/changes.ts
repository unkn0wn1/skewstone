// Changes: the unit of undoable work (ADR 0029). Content kind = draft edits across pages and site parts (ADR 0018).
// Snapshot kind = prior state of a manage write. Every change is a user change; token/session are optional provenance.
//
// A token acts as its owner: whatever the owner may edit, the token may draft and publish. There is no review step.
// Life of a change:   open  ->  publishing -> published  (sent: the same core publish call the Publish button makes)
//                     published -> undone                (an undo change was published)
//                     open  ->  discarded                (thrown away before it was sent)
//                     publishing -> failed               (the publish job gave up)
import { primaryHostOf } from '../site-host'
import { and, desc, eq, inArray } from 'drizzle-orm'
import type { ChangeStatus } from '../../../shared/changes'
import { sameDraft } from '../../../shared/clone'
import { diffPages, type PageDiff } from '../../../shared/diff'
import { newId } from '../../../shared/ids'
import type { InternalOp } from '../../../shared/ops'
import type { SitePartDoc, SitePartKind } from '../../../shared/site-parts'
import {
  decideChange,
  stagingDenial,
  type AgentAction,
  type ChangeDecision,
  type PartFacts,
  type PartTarget,
} from '../../../shared/agent/rules'
import { linkDelta, textLeaves, wordsChanged } from '../../../shared/agent/content'
import { changes, pages, reviews, siteParts, sites, users } from '../../db/schema'
import { audit } from '../audit'
import { can } from '../../../shared/roles'
import { inTx, iso, type ActingAs, type ServiceCtx } from '../context'
import { undoSnapshotChange } from './snapshot-changes'
import { AppError, forbidden, notFound } from '../errors'
import { notify, usersWithRoles } from '../notify'
import { applyPageOps, binPage, readDoc, requirePage, restoreVersion, undoOp } from '../pages'
import { unpublishPage } from '../publish'
import { checksFor, summariseDiff } from '../reviews'
import { publishPage, publishSitePart } from '../publish-now'
import { assertMayUnpublishSitePart, assertMayWriteSitePart } from '../policy/site-part-write'
import { editSitePart, readSitePartDoc, requireSitePart, sitePartChecks } from '../site-parts'
import { changeScreenPath } from './change-screen'
import { assertCanPublish, recordViolation, takeCall } from './limits'
import { publishStatusForJobs } from '../publish-status'
import { queueWebhook } from './webhook'
import type { Principal } from './principal'
import { requireAgentToken } from './principal'
import { tokenRules, type AgentTokenRow, type SignedInAgent } from './tokens'
import type { FieldIssue } from '../../../shared/issues'

export type ChangeRow = typeof changes.$inferSelect

/** Who staged the change. A token carries deny rules. A builder session has none (ADR 0005). */
export type ChangeAuthor = {
  actor: ActingAs
  token: AgentTokenRow | null
  sessionId: string | null
}

export const BUILDER_CHANGE_REASON = 'Created in the builder.'

export function authorOf(agent: SignedInAgent): ChangeAuthor {
  return { actor: agent.actor, token: agent.token, sessionId: null }
}

function ownsChange(row: ChangeRow, author: ChangeAuthor): boolean {
  if (author.token) return row.tokenId === author.token.id
  return row.tokenId == null && row.ownerUserId === author.actor.id
}

export interface ChangeTarget {
  type: 'page' | 'site_part'
  id: string
  label: string
  path?: string
  partKind?: SitePartKind
  /** True when this change created the page. */
  created?: boolean
  actions: AgentAction[]
  /** Draft revision after the agent's last edit. If it moves, someone else has changed the draft since. */
  revision: number
  /** Was there unpublished work on this page or part, from someone else, when the agent first touched it? (Information only: publishing sends the whole draft.) */
  foreignDraft: boolean
  /** Page operation ids the agent made, so a discard can take them back one by one. */
  opIds: string[]
  /** Site parts are replaced whole, so the document before the first edit is kept for discard. */
  beforeDoc?: unknown
  /** Filled in when the change is published. */
  reviewId?: string
  beforePublishedVersionId?: string | null
  afterVersionId?: string
}

export function changeTargets(row: ChangeRow): ChangeTarget[] {
  return row.targets as ChangeTarget[]
}

// ---------------------------------------------------------------------------------------------------------------------
// Staging

function createChangeRow(ctx: ServiceCtx, author: ChangeAuthor, input: { title: string; reason: string; undoOf?: string }): ChangeRow {
  const id = newId('agentChange', ctx.now().getTime())
  const now = iso(ctx)
  ctx.db
    .insert(changes)
    .values({ id, siteId: ctx.siteId, tokenId: author.token?.id ?? null, sessionId: author.sessionId, ownerUserId: author.actor.id, kind: 'content', title: input.title.slice(0, 120), reason: input.reason, status: 'open', targets: [], snapshot: null, undoOf: input.undoOf ?? null, createdAt: now, updatedAt: now })
    .run()
  audit(ctx, author.actor, 'agent.change.created', { type: 'agent_change', id }, { title: input.title, reason: input.reason })
  return requireChange(ctx, id)
}

export function requireChange(ctx: ServiceCtx, id: string): ChangeRow {
  const row = ctx.db.select().from(changes).where(and(eq(changes.id, id), eq(changes.siteId, ctx.siteId))).get()
  if (!row) throw notFound('That change')
  return row
}

const countPhrase = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * One page or one site part keeps the edit's own title. Several become a scope title, so five
 * search-description edits are "Change details of 5 pages" rather than the last page's name.
 */
function changeScopeTitle(targets: ChangeTarget[], proposed: string): string {
  const pages = targets.filter((t) => t.type === 'page').length
  const parts = targets.filter((t) => t.type === 'site_part').length
  if (pages + parts <= 1) return proposed
  if (parts === 0 && proposed.startsWith('Change details of ')) return `Change details of ${countPhrase(pages, 'page', 'pages')}`
  if (parts === 0 && proposed.startsWith('Add text to ')) return `Add text to ${countPhrase(pages, 'page', 'pages')}`
  if (parts === 0 && proposed.startsWith('Create page:')) return `Create ${countPhrase(pages, 'page', 'pages')}`
  if (parts === 0) return `Change ${countPhrase(pages, 'page', 'pages')}`
  if (pages === 0) return `Change ${countPhrase(parts, 'site part', 'site parts')}`
  return `Change ${countPhrase(pages, 'page', 'pages')} and ${countPhrase(parts, 'site part', 'site parts')}`
}

/** The kit-look call names the open change after the footer write. */
export function retitleChange(ctx: ServiceCtx, id: string, title: string): void {
  ctx.db.update(changes).set({ title: title.slice(0, 120), updatedAt: iso(ctx) }).where(and(eq(changes.id, id), eq(changes.siteId, ctx.siteId))).run()
}

/** Drop the open kit-look change, if it is still open. */
export function discardOpenChangeTitled(ctx: ServiceCtx, agent: SignedInAgent, title: string): void {
  const row = ctx.db.select().from(changes).where(and(eq(changes.siteId, ctx.siteId), eq(changes.title, title), eq(changes.status, 'open'))).get()
  if (row) discardChange(ctx, agent, row.id).change
}

function requireOwned(ctx: ServiceCtx, author: ChangeAuthor, id: string): ChangeRow {
  const row = requireChange(ctx, id)
  if (!ownsChange(row, author)) throw notFound('That change')
  return row
}

/** A change an agent may use: its own token's, and still open. */
export function requireOpenChange(ctx: ServiceCtx, agent: SignedInAgent, id: string): ChangeRow {
  const row = requireOwned(ctx, authorOf(agent), id)
  if (row.status !== 'open') {
    throw new AppError('invalid_state', `Change ${id} is "${row.status}", so it cannot be edited any more. Leave out change_id to start a new change.`, undefined, { status: row.status })
  }
  return row
}

/** A change this token made, in any state. */
export function requireOwnChange(ctx: ServiceCtx, agent: SignedInAgent, id: string): ChangeRow {
  return requireOwned(ctx, authorOf(agent), id)
}

/** First string among these input keys. Token bodies use camelCase; the builder uses page_id / site_part_id. */
export function inputId(input: unknown, keys: readonly string[]): string {
  const raw = (input ?? {}) as Record<string, unknown>
  for (const key of keys) {
    const value = raw[key]
    if (typeof value === 'string' && value) return value
  }
  return ''
}

/**
 * The one open content change this caller owns that includes the target, or null.
 * Zero or several: the caller publishes the draft directly and the snapshot is the undo.
 * One: that change is the undo (publish_change). A session does not own a token's change.
 */
export function openOwnedContentChange(
  ctx: ServiceCtx,
  principal: { actor: ActingAs; tokenId?: string },
  target: { type: ChangeTarget['type']; id: string },
): ChangeRow | null {
  if (!target.id) return null
  const rows = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), eq(changes.ownerUserId, principal.actor.id), eq(changes.kind, 'content'), eq(changes.status, 'open')))
    .all()
  const hits = rows.filter((row) => {
    const owned = principal.tokenId ? row.tokenId === principal.tokenId : row.tokenId == null
    return owned && changeTargets(row).some((t) => t.type === target.type && t.id === target.id)
  })
  return hits.length === 1 ? hits[0]! : null
}

type QueuedPublish = {
  publishId: string
  reviewId: string
  versionId: string
  jobId: string
  summary: string
  warnings: FieldIssue[]
  status?: 'queued' | 'publishing' | 'live'
  message?: string
  estimateSeconds?: number
  check?: string
}

/**
 * Send the caller's one open content change when it includes this target.
 * Otherwise run the direct publish. One publish, one undo row.
 */
export function publishOwnedChangeOr(
  ctx: ServiceCtx,
  principal: Principal,
  target: { type: ChangeTarget['type']; id: string },
  how: { note?: string; overrideReason?: string },
  direct: () => QueuedPublish,
): QueuedPublish {
  const open = openOwnedContentChange(ctx, principal, target)
  if (!open) return direct()
  const author: ChangeAuthor = principal.tokenId
    ? { actor: principal.actor, token: requireAgentToken(ctx, principal).token, sessionId: null }
    : { actor: principal.actor, token: null, sessionId: principal.sessionId ?? null }
  const sent = sendAuthoredChange(ctx, author, open, how)
  const sub = sent.subs.find((s) => s.type === target.type && s.id === target.id) ?? sent.subs[0]
  if (!sub) throw new AppError('internal', 'Publishing the change did not publish this target.')
  return { publishId: sub.publishId, reviewId: sub.reviewId, versionId: sub.versionId, jobId: sent.jobId, summary: sub.summary, warnings: sub.warnings, status: sent.status, message: sent.message, estimateSeconds: sent.estimateSeconds, check: sent.check }
}

export function pageHasPendingDraft(ctx: ServiceCtx, page: { draftVersionId: string | null; publishedVersionId: string | null; publishedPath: string | null; path: string }): boolean {
  if (!page.draftVersionId) return false
  if (!page.publishedVersionId) return true
  if (page.publishedPath && page.path !== page.publishedPath) return true
  if (page.draftVersionId === page.publishedVersionId) return false
  return !sameDraft(readDoc(ctx, page.draftVersionId), readDoc(ctx, page.publishedVersionId))
}

function partHasPendingDraft(ctx: ServiceCtx, part: typeof siteParts.$inferSelect): boolean {
  if (!part.draftVersionId) return false
  if (!part.publishedVersionId) return true
  if (part.draftVersionId === part.publishedVersionId) return false
  return !sameDraft(readSitePartDoc(ctx, part, part.draftVersionId), readSitePartDoc(ctx, part, part.publishedVersionId))
}

/** Handed to a tool while it stages edits. Everything it does is in one transaction with the change row. */
export class ChangeHandle {
  constructor(
    readonly ctx: ServiceCtx,
    readonly author: ChangeAuthor,
    public row: ChangeRow,
    private targets: ChangeTarget[],
    /** An admin undoing an agent change is not held to the token's rules. */
    private enforceRules = true,
  ) {}

  get targetList(): ChangeTarget[] {
    return this.targets
  }

  get actor(): ActingAs {
    return this.author.actor
  }

  private rules() {
    return this.author.token ? tokenRules(this.author.token) : []
  }

  private deny(action: AgentAction, target: PartTarget) {
    if (!this.enforceRules) return
    const rule = stagingDenial(this.rules(), action, target)
    if (rule) throw new AppError('rule_denied', `Rule "${rule.label}" on this token does not allow "${action}" here, so no draft was made.`, undefined, { ruleId: rule.id })
  }

  private find(type: ChangeTarget['type'], id: string) {
    return this.targets.find((t) => t.type === type && t.id === id)
  }

  /** Register a page as part of this change (first touch records whether someone else already has unpublished work on it). */
  touchPage(pageId: string, action: AgentAction) {
    const page = requirePage(this.ctx, pageId)
    if (page.workflowState === 'approved') throw new AppError('invalid_state', `The page "${page.title}" is being published right now. Try again in a moment.`, undefined, { pageId })
    this.deny(action, { type: 'page', id: page.id, path: page.path, template: page.template, label: page.title })
    let target = this.find('page', pageId)
    if (!target) {
      target = { type: 'page', id: pageId, label: page.title, path: page.path, actions: [], revision: page.draftRevision, foreignDraft: pageHasPendingDraft(this.ctx, page), opIds: [] }
      this.targets.push(target)
    }
    if (!target.actions.includes(action)) target.actions.push(action)
    return { page, target }
  }

  touchSitePart(partId: string, action: AgentAction) {
    const part = requireSitePart(this.ctx, partId)
    if (part.workflowState === 'approved') throw new AppError('invalid_state', `The ${part.label.toLowerCase()} is being published right now. Try again in a moment.`, undefined, { partId })
    this.deny(action, { type: 'site_part', id: part.id, partKind: part.kind, label: part.label })
    let target = this.find('site_part', partId)
    if (!target) {
      target = { type: 'site_part', id: partId, label: part.label, partKind: part.kind, actions: [], revision: part.draftRevision, foreignDraft: partHasPendingDraft(this.ctx, part), opIds: [], beforeDoc: readSitePartDoc(this.ctx, part) }
      this.targets.push(target)
    }
    if (!target.actions.includes(action)) target.actions.push(action)
    return { part, target }
  }

  /** Change a page draft with page operations. All or nothing. */
  editPage(pageId: string, action: AgentAction, ops: InternalOp[]) {
    const { page, target } = this.touchPage(pageId, action)
    const result = applyPageOps(this.ctx, this.actor, pageId, page.draftRevision, ops)
    target.revision = result.revision
    target.opIds.push(...result.opIds)
    target.label = result.doc.title
    target.path = result.meta.path
    return result
  }

  /** Replace a site part's draft document. */
  editPart(partId: string, action: AgentAction, doc: SitePartDoc) {
    const { part, target } = this.touchSitePart(partId, action)
    const result = editSitePart(this.ctx, this.actor, partId, part.draftRevision, doc)
    target.revision = result.revision
    return result
  }

  /** Register a page this change just created. */
  addCreatedPage(page: { id: string; title: string; path: string; draftRevision: number; template?: string }, action: AgentAction) {
    this.deny(action, { type: 'page', id: page.id, path: page.path, template: page.template ?? '', label: page.title })
    this.targets.push({ type: 'page', id: page.id, label: page.title, path: page.path, created: true, actions: [action], revision: page.draftRevision, foreignDraft: false, opIds: [] })
  }

  pageTarget(pageId: string): ChangeTarget | undefined {
    return this.find('page', pageId)
  }

  save() {
    this.row = this.updateRow({ targets: this.targets })
  }

  updateRow(patch: Partial<typeof changes.$inferInsert>): ChangeRow {
    this.ctx.db.update(changes).set({ ...patch, updatedAt: iso(this.ctx) }).where(eq(changes.id, this.row.id)).run()
    return requireChange(this.ctx, this.row.id)
  }
}

/**
 * Run a staging function against an open change (or a new one), atomically.
 * If the function throws, nothing is kept: no draft edit, no new change.
 */
export function runInChange<T>(ctx: ServiceCtx, agent: SignedInAgent, input: { changeId?: string; title: string; reason: string }, fn: (h: ChangeHandle) => T): { change: ChangeRow; result: T } {
  if (agent.token.access !== 'draft') throw new AppError('forbidden', 'This token is read-only. Ask the site owner for a token that can make drafts.')
  return runInChangeAs(ctx, authorOf(agent), input, fn)
}

/** Stage into one content change. A session author has no token, so no deny rules and no draft-access check. */
export function runInChangeAs<T>(ctx: ServiceCtx, author: ChangeAuthor, input: { changeId?: string; title: string; reason: string }, fn: (h: ChangeHandle) => T): { change: ChangeRow; result: T } {
  return inTx(ctx, () => {
    const row = input.changeId ? requireOwned(ctx, author, input.changeId) : createChangeRow(ctx, author, input)
    if (row.status !== 'open') {
      throw new AppError('invalid_state', `Change ${row.id} is "${row.status}", so it cannot be edited any more. Leave out change_id to start a new change.`, undefined, { status: row.status })
    }
    const handle = new ChangeHandle(ctx, author, row, structuredClone(changeTargets(row)))
    const result = fn(handle)
    if (!handle.targetList.length) throw new AppError('no_matches', 'Nothing was changed.')
    handle.save()
    // A later edit on the same open change replaces the title it was born with, while the change is still one
    // page or one site part. Otherwise "Create page: Visiting" stays after the Hero, the text and the search
    // title (Spencer, 17 Dec 2026). Once it spans more than one, the title names the scope instead of the last page.
    if (input.changeId) {
      const title = changeScopeTitle(handle.targetList, input.title).slice(0, 120)
      if (title && title !== handle.row.title) handle.row = handle.updateRow({ title })
    }
    audit(ctx, author.actor, 'agent.change.edited', { type: 'agent_change', id: row.id }, { targets: handle.targetList.map((t) => ({ type: t.type, id: t.id, actions: t.actions })) })
    return { change: handle.row, result }
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Evaluating

export interface TextChange {
  where: string
  before: string
  after: string
}

export interface TargetEvaluation {
  target: ChangeTarget
  facts: PartFacts
  summary: string
  unchanged: boolean
  blocks?: PageDiff['blocks']
  meta?: string[]
  textChanges: TextChange[]
  blocking: FieldIssue[]
  warnings: FieldIssue[]
}

export interface ChangeEvaluation {
  decision: ChangeDecision
  targets: TargetEvaluation[]
  blocking: FieldIssue[]
}

function textDiff(before: unknown, after: unknown, limit = 25): TextChange[] {
  const a = new Map(textLeaves(before).map((l) => [l.path.join('.'), l.text]))
  const b = new Map(textLeaves(after).map((l) => [l.path.join('.'), l.text]))
  const out: TextChange[] = []
  for (const [k, v] of b) if (a.get(k) !== v && out.length < limit) out.push({ where: k, before: a.get(k) ?? '', after: v })
  for (const [k, v] of a) if (!b.has(k) && out.length < limit) out.push({ where: k, before: v, after: '' })
  return out
}

function siteOrigin(ctx: ServiceCtx): string | null {
  const host = primaryHostOf(ctx)
  return host ? `https://${host}` : null
}

/** What would happen to each part, and what the rules say. Read-only. */
export function evaluateTargets(ctx: ServiceCtx, token: AgentTokenRow | null, targets: ChangeTarget[], opts: { actions?: AgentAction[] } = {}): ChangeEvaluation {
  const origin = siteOrigin(ctx)
  const out: TargetEvaluation[] = []
  // An undo puts back links that were live before, so they are not "new" links for the rule limits.
  const restoring = <T extends { linksAdded: number; newLinkDomains: string[] }>(l: T): T => (opts.actions?.length === 1 && opts.actions[0] === 'undo_change' ? { ...l, linksAdded: 0, newLinkDomains: [] } : l)
  for (const t of targets) {
    if (t.type === 'page') {
      const page = requirePage(ctx, t.id)
      const draft = readDoc(ctx, page.draftVersionId!)
      const live = page.publishedVersionId ? readDoc(ctx, page.publishedVersionId) : null
      const diff = diffPages(live, draft)
      const checks = checksFor(ctx, page.template, draft)
      const links = restoring(linkDelta(live ?? { blocks: [] }, draft, 'block', origin))
      const metaChanged = diff.meta.length > 0 && live !== null
      const unchanged = live !== null && !diff.blocks.length && !metaChanged && page.path === (page.publishedPath ?? page.path)
      out.push({
        target: { ...t, label: page.title, path: page.path },
        facts: {
          target: { type: 'page', id: page.id, path: page.path, template: page.template, label: page.title },
          actions: opts.actions ?? t.actions,
          stats: { sectionsTouched: diff.blocks.length + (metaChanged ? 1 : 0), wordsChanged: wordsChanged(live ?? { blocks: [] }, draft), ...links },
        },
        summary: live ? summariseDiff(diff, (type) => ctx.registry.get(type)?.label.toLowerCase() ?? type) : `New page. ${summariseDiff(diff, (type) => ctx.registry.get(type)?.label.toLowerCase() ?? type)}`,
        unchanged,
        blocks: diff.blocks,
        meta: diff.meta,
        textChanges: textDiff(live ?? { blocks: [] }, draft),
        blocking: checks.blocking.map((i) => ({ ...i, path: `${page.path}: ${i.path}` })),
        warnings: checks.warnings,
      })
    } else {
      const part = requireSitePart(ctx, t.id)
      const draft = readSitePartDoc(ctx, part)
      const live = part.publishedVersionId ? readSitePartDoc(ctx, part, part.publishedVersionId) : null
      const checks = sitePartChecks(ctx, part.kind, draft)
      const links = restoring(linkDelta(live ?? {}, draft, 'sitepart', origin))
      const unchanged = live !== null && sameDraft(live, draft)
      out.push({
        target: { ...t, label: part.label },
        facts: {
          target: { type: 'site_part', id: part.id, partKind: part.kind, label: part.label },
          actions: opts.actions ?? t.actions,
          stats: { sectionsTouched: 1, wordsChanged: wordsChanged(live ?? {}, draft), ...links },
        },
        summary: live ? `Changed the ${part.label.toLowerCase()}` : `New ${part.label.toLowerCase()}`,
        unchanged,
        textChanges: textDiff(live ?? {}, draft),
        blocking: checks.blocking.map((i) => ({ ...i, path: `${part.label}: ${i.path}` })),
        warnings: checks.warnings,
      })
    }
  }
  const decision = decideChange(out.map((o) => o.facts), decisionInput(token))
  return { decision, targets: out, blocking: out.flatMap((o) => o.blocking) }
}

function decisionInput(token: AgentTokenRow | null) {
  return { rules: token ? tokenRules(token) : [] }
}

export function evaluateChange(ctx: ServiceCtx, agent: SignedInAgent, row: ChangeRow): ChangeEvaluation {
  return evaluateTargets(ctx, agent.token, changeTargets(row))
}

// ---------------------------------------------------------------------------------------------------------------------
// Sending: publish

interface SendOptions {
  /** A person undoing an agent change from the admin screens: acts as that person, not held to the token's deny rules. */
  adminActor?: ActingAs
  evaluation?: ChangeEvaluation
  /** What the agent said when publishing. */
  note?: string
  /** Builder Publish-anyway note. The core publish call honours it; a token publish has no override. */
  overrideReason?: string
  /** publish_changes counts one publish for the batch. */
  skipPublishCount?: boolean
  /** publish_changes: targets already put on their way by an earlier change in the same batch, so a page several changes edited goes live once. */
  batchPublishes?: Map<string, SentChange['subs'][number]>
}

export interface SentChange {
  change: ChangeRow
  evaluation: ChangeEvaluation
  published: true
  subs: { type: ChangeTarget['type']; id: string; publishId: string; reviewId: string; versionId: string; jobId: string; summary: string; warnings: FieldIssue[] }[]
  status: 'queued' | 'publishing' | 'live'
  jobId: string
  message: string
  estimateSeconds?: number
  check: string
}

function emailBody(row: ChangeRow, ev: ChangeEvaluation, verb: string): string {
  const lines = [`${verb}: ${row.title}`, `The agent's stated reason: ${row.reason}`, '']
  for (const t of ev.targets) {
    lines.push(`${t.target.type === 'page' ? `Page "${t.target.label}" (${t.target.path})` : `The ${t.target.label.toLowerCase()}`}: ${t.summary}.`)
    for (const c of t.textChanges.slice(0, 8)) lines.push(`  - "${c.before.slice(0, 120)}"  becomes  "${c.after.slice(0, 120)}"`)
    if (t.facts.stats.linksRemoved) lines.push(`  - ${t.facts.stats.linksRemoved} link(s) removed`)
    if (t.facts.stats.linksAdded) lines.push(`  - ${t.facts.stats.linksAdded} link(s) added: ${t.facts.stats.newLinkDomains.join(', ')}`)
  }
  lines.push('', `Change id: ${row.id}`)
  return lines.join('\n')
}

/**
 * Publish every target through the core publish calls, as the token's owner. One transaction, so there is no
 * half-sent change. Only a deny rule on the token, a failing check, or the owner's own rights can stop it.
 */
export function sendChange(ctx: ServiceCtx, agent: SignedInAgent, row: ChangeRow, opts: SendOptions): SentChange {
  return sendAuthoredChange(ctx, authorOf(agent), row, opts)
}

export function sendAuthoredChange(ctx: ServiceCtx, author: ChangeAuthor, row: ChangeRow, opts: SendOptions): SentChange {
  return inTx(ctx, () => {
    const ev = opts.evaluation ?? (author.token ? evaluateChange(ctx, { token: author.token, actor: author.actor }, row) : evaluateTargets(ctx, null, changeTargets(row)))
    if (ev.decision.outcome === 'deny' && !opts.adminActor) {
      throw new AppError('rule_denied', ev.decision.reasons[0] ?? 'A rule on this token does not allow this change.', undefined, { reasons: ev.decision.reasons })
    }
    if (!ev.targets.length) throw new AppError('invalid_state', 'This change has no edits yet. Make an edit first.')
    if (ev.targets.every((t) => t.unchanged)) throw new AppError('invalid_state', 'The edits in this change are already live, so there is nothing to publish. Call discard_change to close it; the live site stays as it is.')
    if (ev.blocking.length && !opts.overrideReason) throw new AppError('validation_failed', 'The change has problems that must be fixed before it can be published. Edit the change to fix them, then try again.', ev.blocking)
    if (author.token && !opts.adminActor && !opts.skipPublishCount) assertCanPublish(ctx, author.token)

    const actor = opts.adminActor ?? author.actor
    const note = author.token
      ? `Published by agent "${author.token.name}" for its owner. Reason given by the agent: ${row.reason}${opts.note ? ` Note: ${opts.note}` : ''}`
      : `${row.reason}${opts.note ? ` Note: ${opts.note}` : ''}`
    const how = { note, basis: publishBasis(opts, author), overrideReason: opts.overrideReason }
    const targets = changeTargets(row).map((t) => ({ ...t }))
    const jobIds: string[] = []
    const subs: SentChange['subs'] = []
    for (const t of targets) {
      const evalT = ev.targets.find((e) => e.target.id === t.id && e.target.type === t.type)!
      if (evalT.unchanged) continue
      const batchKey = `${t.type}:${t.id}`
      const shared = opts.batchPublishes?.get(batchKey)
      // The live pointer only moves when the job runs, so every change in the batch records the same starting version.
      t.beforePublishedVersionId = t.type === 'page' ? requirePage(ctx, t.id).publishedVersionId : requireSitePart(ctx, t.id).publishedVersionId
      const sub = shared ?? (t.type === 'page' ? publishPage(ctx, actor, t.id, how) : publishSitePart(ctx, actor, t.id, how))
      t.reviewId = sub.reviewId
      t.afterVersionId = sub.versionId
      opts.batchPublishes?.set(batchKey, { type: t.type, id: t.id, publishId: sub.publishId, reviewId: sub.reviewId, versionId: sub.versionId, jobId: sub.jobId, summary: sub.summary, warnings: sub.warnings })
      jobIds.push(sub.jobId)
      subs.push({ type: t.type, id: t.id, publishId: sub.publishId, reviewId: sub.reviewId, versionId: sub.versionId, jobId: sub.jobId, summary: sub.summary, warnings: sub.warnings })
    }

    if (author.token && !opts.adminActor && !opts.skipPublishCount) takeCall(ctx, author.token, 'publish')
    const now = iso(ctx)
    ctx.db
      .update(changes)
      .set({ status: 'publishing', targets, decision: { outcome: 'publish', ruleIds: ev.decision.ruleIds, reasons: ev.decision.reasons, via: opts.adminActor ? 'admin_undo' : author.token ? 'agent' : 'builder', jobIds }, appliedAt: now, updatedAt: now })
      .where(eq(changes.id, row.id))
      .run()
    audit(ctx, actor, 'agent.change.published', { type: 'agent_change', id: row.id }, {
      title: row.title,
      reason: row.reason,
      reasons: ev.decision.reasons,
      targets: ev.targets.map((t) => ({ type: t.target.type, id: t.target.id, summary: t.summary, stats: t.facts.stats, textChanges: t.textChanges.slice(0, 10) })),
    })
    const token = author.token
    if (token) {
      notify(ctx, [row.ownerUserId, ...usersWithRoles(ctx, ['admin'])], 'agent_change', `Agent "${token.name}" published: ${row.title}. Change id ${row.id}.`, { type: 'agent_change', id: row.id }, emailBody(row, ev, `Agent "${token.name}" published a change${opts.adminActor ? ' (undo by an admin)' : ''}. To take it back, ask the agent to run undo_change on ${row.id}, or open Settings > Agents > Changes in the builder and press Undo (${(process.env.SITEBUILDER_ORIGIN ?? '').replace(/\/+$/, '')}${changeScreenPath(ctx, row.id)})`))
      queueWebhook(ctx, 'published', () => ({
        text: `Agent "${token.name}" published: ${row.title}${opts.adminActor ? ' (undo by an admin)' : ''}. Change ${row.id}.`,
        token: { id: token.id, name: token.name },
        change: { id: row.id, title: row.title, status: 'publishing', preview_path: changeScreenPath(ctx, row.id) },
        details: { rules: ev.decision.ruleIds, pages: ev.targets.length },
      }))
    }
    const live = publishStatusForJobs(ctx, jobIds, 'get_change')
    return { change: requireChange(ctx, row.id), evaluation: ev, published: true as const, subs, status: live.status, jobId: live.jobId, message: live.message, estimateSeconds: live.estimateSeconds, check: live.check }
  })
}

function publishBasis(opts: SendOptions, author: ChangeAuthor): string {
  if (!author.token) return opts.adminActor ? 'Undo by an admin of a builder change.' : 'Published from the builder.'
  return opts.adminActor ? `Undo by an admin of an agent change (token "${author.token.name}").` : `Published by agent token "${author.token.name}" acting as its owner.`
}

// ---------------------------------------------------------------------------------------------------------------------
// Keeping the change row in step with its publish records

/** Bring a change's status up to date from its reviews (publish jobs run in the background; the review rows are the publish log). */
export function refreshChange(ctx: ServiceCtx, row: ChangeRow): ChangeRow {
  if (row.status === 'published') {
    // An undo that has gone live marks this change "undone". Look at any undo still on its way.
    const pending = ctx.db.select().from(changes).where(and(eq(changes.undoOf, row.id), inArray(changes.status, ['publishing']))).all()
    if (!pending.length) return row
    for (const u of pending) refreshChange(ctx, u)
    return requireChange(ctx, row.id)
  }
  if (row.status !== 'publishing') return row
  const targets = changeTargets(row).map((t) => ({ ...t }))
  const withReview = targets.filter((t) => t.reviewId)
  if (!withReview.length) return row
  const states = withReview.map((t) => ctx.db.select().from(reviews).where(eq(reviews.id, t.reviewId!)).get())
  if (states.some((r) => !r)) return row
  let status: ChangeStatus = row.status
  let decision = row.decision as Record<string, unknown> | null
  if (states.every((r) => r!.state === 'published')) {
    withReview.forEach((t, i) => (t.afterVersionId = states[i]!.versionId))
    status = 'published'
  } else if (states.some((r) => r!.state === 'failed')) {
    status = 'failed'
    decision = { ...(decision ?? {}), failure: states.find((r) => r!.decisionComment?.startsWith('Publish failed'))?.decisionComment ?? 'Publishing failed.' }
  } else return row
  const patch: Partial<typeof changes.$inferInsert> = { status, targets, decision, publishedAt: status === 'published' ? iso(ctx) : row.publishedAt }
  ctx.db.update(changes).set({ ...patch, updatedAt: iso(ctx) }).where(eq(changes.id, row.id)).run()
  if (status === 'published' && row.undoOf) {
    ctx.db.update(changes).set({ status: 'undone', updatedAt: iso(ctx) }).where(and(eq(changes.id, row.undoOf), eq(changes.status, 'published'))).run()
  }
  return requireChange(ctx, row.id)
}

export function listChanges(ctx: ServiceCtx, agent: SignedInAgent, q: { status?: ChangeStatus; limit: number }) {
  const rows = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.tokenId, agent.token.id), q.status ? eq(changes.status, q.status) : undefined))
    .orderBy(desc(changes.createdAt))
    .limit(q.limit)
    .all()
  // Refresh every row first: an undo going live marks its original "undone", which may be an earlier row.
  for (const r of rows) refreshChange(ctx, r)
  return rows.map((r) => requireChange(ctx, r.id))
}

// ---------------------------------------------------------------------------------------------------------------------
// Discard and undo

/** Pages deepest first, so a page is removed or taken offline before the page that contains it. */
function pagesDeepestFirst(ctx: ServiceCtx, targets: ChangeTarget[]): ChangeTarget[] {
  const ids = new Set(targets.map((t) => t.id))
  const parentOf = new Map(targets.map((t) => [t.id, requirePage(ctx, t.id).parentId]))
  const depthOf = new Map<string, number>()
  const visiting = new Set<string>()
  const depth = (id: string): number => {
    const known = depthOf.get(id)
    if (known !== undefined) return known
    if (visiting.has(id)) return 0
    visiting.add(id)
    const parent = parentOf.get(id)
    const d = parent && ids.has(parent) ? 1 + depth(parent) : 0
    visiting.delete(id)
    depthOf.set(id, d)
    return d
  }
  for (const t of targets) depth(t.id)
  return [...targets].sort((a, b) => (depthOf.get(b.id) ?? 0) - (depthOf.get(a.id) ?? 0))
}

/** A draft that matches what is live holds nothing of this change to take back: its edits went live with another publish, or were replaced. */
function draftMatchesLive(ctx: ServiceCtx, t: ChangeTarget): boolean {
  // Pages this change created are removed by the discard, so they are never "already live" here.
  if (t.created) return false
  if (t.type === 'page') {
    const page = requirePage(ctx, t.id)
    return !!page.publishedVersionId && !pageHasPendingDraft(ctx, page)
  }
  const part = requireSitePart(ctx, t.id)
  return !!part.publishedVersionId && !partHasPendingDraft(ctx, part)
}

export interface DiscardedChange {
  change: ChangeRow
  /** Labels of the pages and parts left as they are, because their draft already matched what is live. */
  alreadyLive: string[]
  message: string
}

function discardMessage(targets: number, alreadyLive: string[]): string {
  if (!alreadyLive.length) return 'The drafts are back to how they were before this change. The live site was not touched.'
  if (alreadyLive.length === targets) return 'Nothing was taken back: the edits in this change are already live (another publish sent them). The change is closed. To take them off the live site, publish a new change or use undo_change on the change that sent them.'
  return `The other drafts are back to how they were. Already live, so left as they are: ${alreadyLive.join(', ')}. The live site was not touched.`
}

/** Throw away an open change: take the agent's edits back out of the drafts. Refused if someone else has touched them since. */
export function discardChange(ctx: ServiceCtx, agent: SignedInAgent, changeId: string): DiscardedChange {
  return discardAuthoredChange(ctx, authorOf(agent), changeId)
}

export function discardAuthoredChange(ctx: ServiceCtx, author: ChangeAuthor, changeId: string): DiscardedChange {
  return inTx(ctx, () => {
    const row = requireOwned(ctx, author, changeId)
    if (row.status !== 'open') throw new AppError('invalid_state', `Change ${row.id} is "${row.status}". Only an open change can be discarded. To take back something that is live, use undo_change.`, undefined, { status: row.status })
    const all = changeTargets(row)
    const live = all.filter((t) => draftMatchesLive(ctx, t))
    const targets = all.filter((t) => !live.includes(t))
    const conflicts: string[] = []
    for (const t of targets) {
      if (t.created) continue
      if (t.type === 'page') {
        const page = requirePage(ctx, t.id)
        if (page.draftRevision !== t.revision) conflicts.push(`${page.title}: it was changed by someone else after the agent's edit`)
      } else {
        const part = requireSitePart(ctx, t.id)
        if (part.draftRevision !== t.revision) conflicts.push(`${part.label}: it was changed by someone else after the agent's edit`)
      }
    }
    if (conflicts.length) throw new AppError('conflict', `The change was not discarded, because ${conflicts.join('; ')}. A person can discard the draft in the builder.`, undefined, { conflicts })
    // Put menus and other edits back before removing pages, so a menu link does not block the bin.
    // Inner pages go before the pages that contain them.
    for (const t of targets) {
      if (t.created) continue
      if (t.type === 'page') {
        for (const opId of [...t.opIds].reverse()) undoOp(ctx, author.actor, t.id, opId)
      } else {
        const part = requireSitePart(ctx, t.id)
        editSitePart(ctx, author.actor, t.id, part.draftRevision, t.beforeDoc)
      }
    }
    for (const t of pagesDeepestFirst(ctx, targets.filter((t) => t.type === 'page' && t.created))) binPage(ctx, author.actor, t.id)
    ctx.db.update(changes).set({ status: 'discarded', updatedAt: iso(ctx) }).where(eq(changes.id, row.id)).run()
    const alreadyLive = live.map((t) => t.label)
    audit(ctx, author.actor, 'agent.change.discarded', { type: 'agent_change', id: row.id }, alreadyLive.length ? { alreadyLive: live.map((t) => ({ type: t.type, id: t.id })) } : undefined)
    return { change: requireChange(ctx, row.id), alreadyLive, message: discardMessage(all.length, alreadyLive) }
  })
}

/**
 * Content undo must be allowed as the original write(s), not merely as undo_change / ownership.
 * Role can() for page.edit / the site-part write / page.unpublish, and (for agent undoes) token deny rules
 * on each recorded action on each target.
 */
function assertMayUndoContentChange(
  ctx: ServiceCtx,
  original: ChangeRow,
  actor: ActingAs,
  opts: { agent?: SignedInAgent },
): void {
  for (const t of changeTargets(original)) {
    if (t.type === 'page') {
      if (!can(actor, 'page.edit')) throw forbidden(`You may not undo changes to "${t.label}".`)
      if (!t.beforePublishedVersionId && !can(actor, 'page.unpublish')) {
        throw forbidden(`You may not take "${t.label}" offline to undo that change.`)
      }
      if (opts.agent) {
        const page = requirePage(ctx, t.id)
        const target: PartTarget = { type: 'page', id: page.id, path: page.path, template: page.template, label: page.title }
        for (const action of t.actions) {
          if (action === 'undo_change') continue
          const rule = stagingDenial(tokenRules(opts.agent.token), action, target)
          if (rule) {
            throw new AppError(
              'rule_denied',
              `Rule "${rule.label}" on this token does not allow "${action}" on "${page.title}", so the change was not undone.`,
              undefined,
              { ruleId: rule.id },
            )
          }
        }
      }
      continue
    }
    const part = requireSitePart(ctx, t.id)
    const current = readSitePartDoc(ctx, part)
    const restored = t.beforePublishedVersionId ? readSitePartDoc(ctx, part, t.beforePublishedVersionId) : (t.beforeDoc as SitePartDoc | undefined)
    if (!restored) assertMayUnpublishSitePart(actor, part.kind)
    else assertMayWriteSitePart(actor, part.kind, current, restored)
    if (opts.agent) {
      const part = requireSitePart(ctx, t.id)
      const target: PartTarget = { type: 'site_part', id: part.id, partKind: part.kind, label: part.label }
      for (const action of t.actions) {
        if (action === 'undo_change') continue
        const rule = stagingDenial(tokenRules(opts.agent.token), action, target)
        if (rule) {
          throw new AppError(
            'rule_denied',
            `Rule "${rule.label}" on this token does not allow "${action}" on "${part.label}", so the change was not undone.`,
            undefined,
            { ruleId: rule.id },
          )
        }
      }
    }
  }
}

/**
 * Undo a published change. Puts each page and part back to the version that was live before it, as a new change that
 * is published the same way as any other (the owner's own rights, the token's deny rules). Pages the change created
 * are taken offline with the core unpublish call. Refused if anyone has published over the change since (use a site
 * rollback then).
 */
export async function undoChange(ctx: ServiceCtx, agent: SignedInAgent, changeId: string, input: { reason: string; adminActor?: ActingAs }) {
  return undoAuthoredChange(ctx, authorOf(agent), changeId, input)
}

export async function undoAuthoredChange(ctx: ServiceCtx, author: ChangeAuthor, changeId: string, input: { reason: string; adminActor?: ActingAs }) {
  const original = refreshChange(ctx, input.adminActor ? requireChange(ctx, changeId) : requireOwned(ctx, author, changeId))
  const signing = author.token ? { token: author.token, actor: author.actor } : undefined
  if (original.kind === 'snapshot') {
    const actor = input.adminActor ?? author.actor
    const r = await undoSnapshotChange(ctx, original, {
      reason: input.reason,
      actor,
      agent: input.adminActor ? undefined : signing,
    })
    return {
      undo: requireChange(ctx, r.undoId),
      original: requireChange(ctx, r.originalId),
      evaluation: null,
      published: true,
      pagesTakenOffline: [] as string[],
    }
  }
  return inTx(ctx, () => {
    if (original.status !== 'published') {
      throw new AppError('invalid_state', original.status === 'undone' ? `Change ${original.id} was already undone.` : `Change ${original.id} is "${original.status}". Only a published change can be undone. If it is still open, use discard_change.`, undefined, { status: original.status })
    }
    const conflicts: string[] = []
    const targets = changeTargets(original)
    for (const t of targets) {
      const live = t.type === 'page' ? requirePage(ctx, t.id).publishedVersionId : requireSitePart(ctx, t.id).publishedVersionId
      if (live !== t.afterVersionId) conflicts.push(`${t.label}: it has been published again since this change`)
    }
    if (conflicts.length) throw new AppError('conflict', `Cannot undo change ${original.id} automatically, because ${conflicts.join('; ')}. Undoing would also remove the later work. Ask an admin to roll the site back to an earlier release, or make the edit you want as a new change.`, undefined, { conflicts })

    // Pages this change created have no earlier live version, so undoing means taking them offline. The other parts
    // are put back first, then the new pages are taken offline, inner pages first (publish jobs run in order, so a
    // menu stops linking to a page before that page goes, and a page goes before the page that contains it).
    const created = pagesDeepestFirst(ctx, targets.filter((t) => t.type === 'page' && !t.beforePublishedVersionId))
    const actor = input.adminActor ?? author.actor
    assertMayUndoContentChange(ctx, original, actor, { agent: input.adminActor ? undefined : signing })
    const undoBasis = author.token
      ? input.adminActor
        ? `Undo by an admin of an agent change ${original.id} (token "${author.token.name}").`
        : `Undo of the token's own change ${original.id}.`
      : `Undo from the builder of change ${original.id}.`
    if (created.length && author.token && !input.adminActor) {
      for (const t of created) {
        const page = requirePage(ctx, t.id)
        const rule = stagingDenial(tokenRules(author.token), 'undo_change', { type: 'page', id: page.id, path: page.path, template: page.template, label: page.title })
        if (rule) throw new AppError('rule_denied', `Rule "${rule.label}" on this token does not allow "undo_change" on "${page.title}", so nothing was changed.`, undefined, { ruleId: rule.id })
      }
    }
    const rest = targets.filter((t) => !created.includes(t))
    const takeOffline = () => {
      for (const t of created) {
        const page = requirePage(ctx, t.id)
        if (!page.publishedVersionId) continue
        unpublishPage(ctx, actor, t.id, undefined, undoBasis)
      }
      if (created.length) audit(ctx, actor, 'agent.change.pages_taken_offline', { type: 'agent_change', id: original.id }, { pages: created.map((t) => ({ id: t.id, title: t.label, path: t.path })), basis: undoBasis })
    }
    if (!rest.length) {
      takeOffline()
      ctx.db.update(changes).set({ status: 'undone', updatedAt: iso(ctx) }).where(eq(changes.id, original.id)).run()
      audit(ctx, actor, 'agent.change.undone', { type: 'agent_change', id: original.id }, { reason: input.reason, pagesTakenOffline: created.length })
      return { undo: null, original: requireChange(ctx, original.id), evaluation: null, published: true, pagesTakenOffline: created.map((t) => t.label) }
    }

    const undoRow = createChangeRow(ctx, author, { title: `Undo: ${original.title}`, reason: input.reason, undoOf: original.id })
    const handle = new ChangeHandle(ctx, author, undoRow, [], !input.adminActor)
    for (const t of rest) {
      if (t.type === 'page') {
        handle.touchPage(t.id, 'undo_change')
        const page = requirePage(ctx, t.id)
        const restored = restoreVersion(ctx, actor, t.id, t.beforePublishedVersionId!)
        const tt = handle.pageTarget(t.id)!
        tt.revision = restored.revision
        tt.foreignDraft = tt.foreignDraft || page.draftRevision !== t.revision
      } else {
        if (!t.beforePublishedVersionId && !t.beforeDoc) throw new AppError('invalid_state', `The ${t.label.toLowerCase()} had no earlier live version to go back to. Ask an admin to undo it from Settings > Agents, or to roll the site back.`)
        const part = requireSitePart(ctx, t.id)
        const { target } = handle.touchSitePart(t.id, 'undo_change')
        target.foreignDraft = target.foreignDraft || part.draftRevision !== t.revision
        const before = t.beforePublishedVersionId ? readSitePartDoc(ctx, part, t.beforePublishedVersionId) : (t.beforeDoc as SitePartDoc)
        target.revision = editSitePart(ctx, actor, t.id, part.draftRevision, before).revision
      }
    }
    handle.save()
    const row = handle.row
    const evaluation = evaluateTargets(ctx, author.token, changeTargets(row), { actions: ['undo_change'] })
    const sent = sendAuthoredChange(ctx, author, row, { evaluation, adminActor: input.adminActor })
    if (created.length) takeOffline()
    return { undo: sent.change, original: requireChange(ctx, original.id), evaluation, published: sent.published, pagesTakenOffline: created.map((t) => t.label) }
  })
}

/** Summary of an owner and token for the admin screens. */
export function ownerName(ctx: ServiceCtx, userId: string): string {
  return ctx.db.select({ name: users.name }).from(users).where(eq(users.id, userId)).get()?.name ?? 'Someone'
}

export function violationGuard<T>(ctx: ServiceCtx, token: AgentTokenRow, fn: () => T): T {
  try {
    return fn()
  } catch (error) {
    if (error instanceof AppError && ['rule_denied', 'forbidden'].includes(error.code)) recordViolation(ctx, token)
    throw error
  }
}

