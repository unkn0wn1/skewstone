// What an admin can do with agent changes: see them all, and undo any of them in one step.
// The undo is a normal change that publishes straight away, as the admin: the token's deny rules and rate limits do not apply to a person.
import { tokenLabels } from './user-tokens'
import { and, desc, eq, inArray, like, or, sql } from 'drizzle-orm'
import { diffPages } from '../../../shared/diff'
import { ACTION_LABELS, AGENT_ACTIONS } from '../../../shared/agent/rules'
import { RULE_PRESETS } from '../../../shared/agent/presets'
import { changes, auditEvents } from '../../db/schema'
import { audit } from '../audit'
import { readDoc, requirePage } from '../pages'
import { readSitePartDoc, requireSitePart } from '../site-parts'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'
import { can } from '../../../shared/roles'
import { changeTargets, refreshChange, requireChange, undoChange, type ChangeRow } from './changes'
import { changeView } from './gateway'
import { publishStatusForJobs } from '../publish-status'
import { snapshotRowUndoable, undoSnapshotChange } from './snapshot-changes'
import { requireAgentToken, type SignedInAgent } from './tokens'

/** One can() gate for a person and a token (ADR 0005): a token is its owner. */
function requireAdmin(actor: ActingAs, message = 'Only admins can see and undo agent changes.') {
  if (!can(actor, 'settings.manage')) throw forbidden(message)
}

/** The token that made a change, wearing the admin's identity. For reading a change the way its token sees it. */
function agentFor(ctx: ServiceCtx, admin: ActingAs, row: ChangeRow): SignedInAgent {
  if (!row.tokenId) throw notFound('That change')
  return { token: requireAgentToken(ctx, row.tokenId), actor: admin }
}

export function listAllChanges(ctx: ServiceCtx, admin: ActingAs, q: { status?: ChangeRow['status']; tokenId?: string; limit: number }) {
  requireAdmin(admin)
  const rows = ctx.db
    .select()
    .from(changes)
    .where(and(eq(changes.siteId, ctx.siteId), q.status ? eq(changes.status, q.status) : undefined, q.tokenId ? eq(changes.tokenId, q.tokenId) : undefined))
    .orderBy(desc(changes.createdAt))
    .limit(q.limit)
    .all()
  const names = tokenLabels(ctx)
  // Refresh every row first: an undo going live marks its original "undone", which may be an earlier row.
  for (const r of rows) refreshChange(ctx, r)
  return rows.map((r) => {
    const row = requireChange(ctx, r.id)
    const stored = row.decision as { jobIds?: string[] } | null
    const live = row.status === 'publishing' && stored?.jobIds?.length ? publishStatusForJobs(ctx, stored.jobIds, 'get_change') : row.status === 'published' ? { status: 'live' as const, message: 'Live' } : null
    return { id: row.id, title: row.title, status: row.status, reason: row.reason, tokenId: row.tokenId, tokenName: row.tokenId ? (names.get(row.tokenId) ?? 'Deleted token') : 'Builder', createdAt: row.createdAt, publishedAt: row.publishedAt, undoOf: row.undoOf, undoable: snapshotRowUndoable(row), targets: changeTargets(row).map((t) => ({ type: t.type, id: t.id, label: t.label, path: t.path ?? null })), ...(live ? { publishStatus: live.status, publishMessage: live.message } : {}) }
  })
}

export function getAnyChange(ctx: ServiceCtx, admin: ActingAs, id: string) {
  requireAdmin(admin)
  const row = requireChange(ctx, id)
  if (row.siteId !== ctx.siteId) throw notFound('That change')
  // Snapshot / builder rows may have no token; content changeView needs a token principal.
  if (row.kind === 'snapshot' || !row.tokenId) {
    const tokenName = row.tokenId ? (tokenLabels(ctx).get(row.tokenId) ?? 'Deleted token') : 'Builder'
    return {
      change: {
        id: row.id,
        title: row.title,
        status: row.status,
        reason: row.reason,
        created_at: row.createdAt,
        applied_at: row.appliedAt,
        published_at: row.publishedAt,
        undo_of: row.undoOf,
        targets: [],
        token_name: tokenName,
        kind: row.kind,
      },
      next_steps: row.status === 'published' && snapshotRowUndoable(row) ? ['Undo from Settings › Agents › Changes if this should go back.'] : [],
    }
  }
  return changeView(ctx, agentFor(ctx, admin, row), row)
}

/** Undo a published change as an admin (person or admin token). Goes live without a rule; refused if the pages were published again since. */
export async function adminUndoChange(ctx: ServiceCtx, admin: ActingAs, id: string, reason: string) {
  requireAdmin(admin, 'Only admins can undo another principal\'s change.')
  const row = requireChange(ctx, id)
  if (row.siteId !== ctx.siteId) throw notFound('That change')
  if (reason.trim().length < 5) throw new AppError('validation_failed', 'Say why in a sentence.', [{ path: 'reason', message: 'At least 5 characters.' }])
  if (row.kind === 'snapshot') {
    const r = await undoSnapshotChange(ctx, row, { reason: reason.trim(), actor: admin })
    return { undoChangeId: r.undoId, published: true, pagesTakenOffline: [] as string[], original: { id: r.originalId, status: 'undone' as const } }
  }
  const agent = agentFor(ctx, admin, row)
  const r = await undoChange(ctx, agent, id, { reason: reason.trim(), adminActor: admin })
  return { undoChangeId: r.undo?.id ?? null, published: r.published, pagesTakenOffline: r.pagesTakenOffline, original: changeView(ctx, agent, r.original).change }
}

/** Ready-made rule sets and the action vocabulary, for Settings and for an admin token. */
export function presetsView(admin: ActingAs) {
  requireAdmin(admin, 'Only admins can see agent rule presets.')
  return { presets: RULE_PRESETS, actions: AGENT_ACTIONS.map((key) => ({ key, label: ACTION_LABELS[key] })) }
}

/** Audit events about agents: their tokens, edits, publishes, blocked attempts and the alerts, newest first. */
export function listAgentAudit(ctx: ServiceCtx, admin: ActingAs, q: { page: number; pageSize: number; tokenId?: string }) {
  requireAdmin(admin)
  const mine = or(like(auditEvents.action, 'agent.%'), inArray(auditEvents.action, ['review.approved_by_rule', 'review.approved_admin_undo']), eq(auditEvents.actorType, 'agent'))
  const where = and(eq(auditEvents.siteId, ctx.siteId), mine, q.tokenId ? or(eq(auditEvents.actorId, q.tokenId), eq(auditEvents.targetId, q.tokenId), sql`json_extract(${auditEvents.details}, '$.tokenId') = ${q.tokenId}`) : undefined)
  const total = ctx.db.select({ n: sql<number>`count(*)` }).from(auditEvents).where(where).get()?.n ?? 0
  const items = ctx.db.select().from(auditEvents).where(where).orderBy(desc(auditEvents.at)).limit(q.pageSize).offset((q.page - 1) * q.pageSize).all()
  const names = tokenLabels(ctx)
  return { items: items.map((e) => ({ ...e, tokenName: (e.targetType === 'agent_token' && e.targetId ? names.get(e.targetId) : null) ?? (e.actorType === 'agent' && e.actorId ? names.get(e.actorId) : null) ?? null })), page: q.page, pageSize: q.pageSize, total }
}

/**
 * The pages and site parts a change touches, as they are now and as they were before, so the Settings screen can show
 * them rendered with the differences marked. Open and waiting changes show the draft against live. Finished ones show
 * what is live now against what was live before the change.
 */
export function previewForAdmin(ctx: ServiceCtx, admin: ActingAs, id: string) {
  requireAdmin(admin)
  const row = requireChange(ctx, id)
  if (row.siteId !== ctx.siteId) throw notFound('That change')
  const fresh = refreshChange(ctx, row)
  const finished = fresh.status === 'published' || fresh.status === 'undone'
  const items = changeTargets(fresh).map((t) => {
    if (t.type === 'page') {
      const page = requirePage(ctx, t.id)
      const nowId = finished ? page.publishedVersionId : page.draftVersionId
      const beforeId = finished ? (t.beforePublishedVersionId ?? null) : page.publishedVersionId
      const doc = nowId ? readDoc(ctx, nowId) : null
      const before = beforeId ? readDoc(ctx, beforeId) : null
      return { type: 'page' as const, id: page.id, title: page.title, path: page.path, created: !!t.created, doc, hasBefore: !!before, diff: doc ? diffPages(before, doc) : null }
    }
    const part = requireSitePart(ctx, t.id)
    const nowId = finished ? part.publishedVersionId : part.draftVersionId
    return { type: 'site_part' as const, id: part.id, title: part.label, kind: part.kind, doc: nowId ? readSitePartDoc(ctx, part, nowId) : null, hasBefore: !!(finished ? t.beforePublishedVersionId : part.publishedVersionId) }
  })
  const tokenName = fresh.tokenId ? (tokenLabels(ctx).get(fresh.tokenId) ?? 'Deleted token') : 'Builder'
  const undoable = fresh.status === 'published' && !fresh.undoOf
  const stored = fresh.decision as { jobIds?: string[] } | null
  const live = fresh.status === 'publishing' && stored?.jobIds?.length ? publishStatusForJobs(ctx, stored.jobIds, 'get_change') : fresh.status === 'published' ? { status: 'live' as const, message: 'Live' } : null
  return { change: { id: fresh.id, title: fresh.title, status: fresh.status, reasonByAgent: fresh.reason, tokenId: fresh.tokenId, tokenName, createdAt: fresh.createdAt, publishedAt: fresh.publishedAt, undoOf: fresh.undoOf, decision: fresh.decision, ...(live ? { publishStatus: live.status, publishMessage: live.message } : {}) }, mode: finished ? ('after_publish' as const) : ('draft' as const), undoable, items }
}
