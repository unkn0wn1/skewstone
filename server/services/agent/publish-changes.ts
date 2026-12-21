// Publish several open changes as one merged release. Checks still run per change, up front.
import { inTx, type ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import { requireAgentToken, type Principal } from './principal'
import { requireAgentToken as tokenRow } from './tokens'
import { publishStatusForJobs } from '../publish-status'
import { assertMayPublishChanges } from '../policy/publish-changes'
import {
  authorOf,
  changeTargets,
  type SentChange,
  evaluateChange,
  evaluateTargets,
  requireChange,
  requireOwnChange,
  sendAuthoredChange,
  type ChangeRow,
} from './changes'
import { findChange } from '../../repos/changes'

export interface PublishChangesResult {
  published: true
  status: 'queued' | 'publishing' | 'live'
  job_id: string
  message: string
  check: string
  estimate_seconds?: number
  change_ids: string[]
}

type BatchPublishes = Map<string, SentChange['subs'][number]>

function openOrThrow(row: ChangeRow): void {
  if (row.status !== 'open') {
    throw new AppError('invalid_state', `Change ${row.id} is "${row.status}", so it cannot be published.`, undefined, { status: row.status })
  }
}

function loadForPublish(ctx: ServiceCtx, principal: Principal, id: string): ChangeRow {
  if (principal.tokenId) return requireOwnChange(ctx, requireAgentToken(ctx, principal), id)
  const row = findChange(ctx.db, ctx.siteId, id)
  if (!row) throw notFound('That change')
  return requireChange(ctx, id)
}

function refuseIfBlocked(ctx: ServiceCtx, principal: Principal, row: ChangeRow): void {
  if (principal.tokenId) {
    const ev = evaluateChange(ctx, requireAgentToken(ctx, principal), row)
    if (ev.decision.outcome === 'deny') throw new AppError('rule_denied', ev.decision.reasons[0] ?? 'A rule on this token does not allow this change.', undefined, { reasons: ev.decision.reasons })
    if (ev.blocking.length) throw new AppError('validation_failed', 'The change has problems that must be fixed before it can be published. Edit the change to fix them, then try again.', ev.blocking)
    return
  }
  const ev = evaluateTargets(ctx, null, changeTargets(row))
  if (ev.blocking.length) throw new AppError('validation_failed', 'The change has problems that must be fixed before it can be published. Edit the change to fix them, then try again.', ev.blocking)
}

function sendOne(ctx: ServiceCtx, principal: Principal, row: ChangeRow, batchPublishes: BatchPublishes, note?: string) {
  const opts = { note, skipPublishCount: true, batchPublishes }
  if (principal.tokenId) {
    return sendAuthoredChange(ctx, authorOf(requireAgentToken(ctx, principal)), row, opts)
  }
  const own = row.tokenId == null && row.ownerUserId === principal.actor.id
  if (own) return sendAuthoredChange(ctx, { actor: principal.actor, token: null, sessionId: principal.sessionId ?? null }, row, opts)
  const token = row.tokenId ? tokenRow(ctx, row.tokenId) : null
  return sendAuthoredChange(ctx, { actor: principal.actor, token, sessionId: principal.sessionId ?? null }, row, { ...opts, adminActor: principal.actor })
}

/** Queue every listed change, then report one status for the merged publish. */
export function publishChanges(ctx: ServiceCtx, principal: Principal, input: { change_ids: string[]; note?: string }): PublishChangesResult {
  const ids = [...new Set(input.change_ids)]
  if (!ids.length) throw new AppError('validation_failed', 'Name at least one change to publish.', [{ path: 'change_ids', message: 'Needed.' }])
  assertMayPublishChanges(ctx, principal, ids)
  return inTx(ctx, () => {
    const rows = ids.map((id) => {
      const row = loadForPublish(ctx, principal, id)
      openOrThrow(row)
      refuseIfBlocked(ctx, principal, row)
      return row
    })
    // Each page or part goes live once per batch; changes that share it follow the same publish.
    const batchPublishes: BatchPublishes = new Map()
    const jobIds: string[] = []
    for (const row of rows) jobIds.push(...sendOne(ctx, principal, row, batchPublishes, input.note).subs.map((s) => s.jobId))
    const live = publishStatusForJobs(ctx, jobIds, 'get_change')
    return {
      published: true as const,
      status: live.status,
      job_id: live.jobId,
      message: live.message,
      check: live.check,
      ...(live.estimateSeconds ? { estimate_seconds: live.estimateSeconds } : {}),
      change_ids: ids,
    }
  })
}
