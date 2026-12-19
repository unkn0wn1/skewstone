// Create, list, cancel and restore a page schedule. The worker fires it in fire.ts.
import { PENDING_SCHEDULES_PER_SITE, SCHEDULE_MAX_LEAD_MS, SCHEDULE_MIN_LEAD_MS } from '../../../shared/budgets'
import { newId } from '../../../shared/ids'
import { readSettings } from '../../../shared/settings'
import { wallInZone, wallIsFolded, zonedWallToUtc } from '../../../shared/zoned-time'
import { findSiteSettings } from '../../repos/sites'
import {
  countPendingSchedules,
  findPendingSchedule,
  findSchedule,
  findSchedulePage,
  insertSchedule,
  listSchedulesForPage,
  pendingSchedulesForPage,
  pendingSchedulesForToken,
  updateSchedule,
  type SchedulePage,
  type ScheduleRow,
} from '../../repos/schedules'
import { audit } from '../audit'
import { inTx, iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import { enqueueJob } from '../jobs'
import { useMultisite } from '../multisite/state'
import { activeSites } from '../site-pool'

export type ScheduleKind = 'publish_page' | 'unpublish_page'

export type ScheduleView = {
  schedule_id: string
  kind: string
  page_id: string | null
  at: string
  at_utc: string
  timezone: string
  folded: boolean
  status: string
  edited_since: boolean
  note: string | null
}

type ScheduleInput = {
  kind: ScheduleKind
  pageId: string
  at: Date
  note?: string
  overrideReason?: string
  redirectTo?: string | null
  tokenId?: string | null
  reason: string
}

export function siteZone(ctx: ServiceCtx): string {
  return readSettings(findSiteSettings(ctx.db, ctx.siteId)).timezone
}

/** The UTC instant for a site-local wall time. A gap or a bad value is a validation error. */
export function parseScheduleAt(ctx: ServiceCtx, wall: string): Date {
  const parsed = zonedWallToUtc(siteZone(ctx), wall)
  if (!parsed.ok) throw new AppError('validation_failed', parsed.message, [{ path: parsed.field, message: parsed.message }])
  return parsed.at
}

export function scheduleView(row: ScheduleRow, page: SchedulePage | undefined, zone: string): ScheduleView {
  const at = new Date(row.runAt)
  return {
    schedule_id: row.id,
    kind: row.kind,
    page_id: row.pageId,
    at: wallInZone(at, zone),
    at_utc: at.toISOString(),
    timezone: zone,
    folded: wallIsFolded(at, zone),
    status: row.status,
    edited_since: !!page && !page.deletedAt && row.draftRevision !== null && page.draftRevision !== row.draftRevision,
    note: row.note,
  }
}

function requireEditablePage(ctx: ServiceCtx, pageId: string): SchedulePage {
  const page = findSchedulePage(ctx.db, ctx.siteId, pageId)
  if (!page || page.deletedAt) throw notFound('That page')
  if (page.workflowState === 'approved') throw new AppError('invalid_state', 'This page is being published. Try again in a moment.')
  return page
}

function assertWhen(ctx: ServiceCtx, at: Date): void {
  const lead = at.getTime() - ctx.now().getTime()
  if (lead < SCHEDULE_MIN_LEAD_MS) {
    throw new AppError('validation_failed', 'Pick a time at least a minute from now.', [{ path: 'at', message: 'Pick a time at least a minute from now.' }])
  }
  if (lead > SCHEDULE_MAX_LEAD_MS) {
    throw new AppError('validation_failed', 'Pick a time within the next year.', [{ path: 'at', message: 'Pick a time within the next year.' }])
  }
}

function assertUnpublish(page: SchedulePage, kind: ScheduleKind): void {
  if (kind !== 'unpublish_page') return
  if (page.isSystem) throw new AppError('invalid_state', "System pages can't be taken offline.")
  if (!page.publishedVersionId) throw new AppError('invalid_state', "This page isn't live.")
}

function pageTarget(row: ScheduleRow): { type: 'page'; id: string } | undefined {
  return row.pageId ? { type: 'page', id: row.pageId } : undefined
}

function closeRow(ctx: ServiceCtx, actor: ActingAs, row: ScheduleRow, status: 'cancelled' | 'replaced', reason: string): void {
  updateSchedule(ctx.db, ctx.siteId, row.id, { status, result: { reason }, finishedAt: iso(ctx) })
  audit(ctx, actor, status === 'replaced' ? 'schedule.replaced' : 'schedule.cancelled', pageTarget(row), { scheduleId: row.id, reason })
}

function writeRow(ctx: ServiceCtx, actor: ActingAs, page: SchedulePage, input: ScheduleInput, existing: ScheduleRow | undefined) {
  if (existing) closeRow(ctx, actor, existing, 'replaced', 'replaced')
  const id = newId('schedule', ctx.now().getTime())
  const jobId = enqueueJob(ctx, 'fire_schedule', { scheduleId: id }, { runAt: input.at, createdBy: actor.id })
  const row: ScheduleRow = {
    id,
    siteId: ctx.siteId,
    kind: input.kind,
    pageId: page.id,
    runAt: input.at.toISOString(),
    status: 'scheduled',
    jobId,
    createdBy: actor.id,
    tokenId: input.tokenId ?? null,
    note: input.note ?? null,
    overrideReason: input.overrideReason ?? null,
    redirectTo: input.kind === 'unpublish_page' ? (input.redirectTo ?? null) : null,
    draftRevision: page.draftRevision,
    result: null,
    createdAt: iso(ctx),
    finishedAt: null,
  }
  insertSchedule(ctx.db, row)
  audit(ctx, actor, 'schedule.created', { type: 'page', id: page.id }, { scheduleId: id, kind: input.kind, at: row.runAt, reason: input.reason, replacedId: existing?.id ?? null })
  return { row, replacedId: existing?.id ?? null }
}

export function schedulePage(ctx: ServiceCtx, actor: ActingAs, input: ScheduleInput): { schedule: ScheduleView; replaced_id: string | null } {
  const page = requireEditablePage(ctx, input.pageId)
  assertUnpublish(page, input.kind)
  assertWhen(ctx, input.at)
  const existing = findPendingSchedule(ctx.db, ctx.siteId, page.id, input.kind)
  if (!existing && countPendingSchedules(ctx.db, ctx.siteId) >= PENDING_SCHEDULES_PER_SITE) {
    throw new AppError('invalid_state', `This site already has ${PENDING_SCHEDULES_PER_SITE} scheduled times. Cancel one first.`)
  }
  const saved = inTx(ctx, () => writeRow(ctx, actor, page, input, existing))
  return { schedule: scheduleView(saved.row, page, siteZone(ctx)), replaced_id: saved.replacedId }
}

export function listPageSchedules(ctx: ServiceCtx, pageId: string): { timezone: string; schedules: ScheduleView[] } {
  const page = findSchedulePage(ctx.db, ctx.siteId, pageId)
  if (!page || page.deletedAt) throw notFound('That page')
  const zone = siteZone(ctx)
  return { timezone: zone, schedules: listSchedulesForPage(ctx.db, ctx.siteId, pageId).map((row) => scheduleView(row, page, zone)) }
}

export function cancelSchedule(ctx: ServiceCtx, actor: ActingAs, id: string): ScheduleView {
  const row = findSchedule(ctx.db, ctx.siteId, id)
  if (!row) throw notFound('That schedule')
  if (row.status !== 'scheduled') throw new AppError('invalid_state', 'That schedule is not waiting.')
  inTx(ctx, () => closeRow(ctx, actor, row, 'cancelled', 'cancelled'))
  return scheduleView({ ...row, status: 'cancelled', result: { reason: 'cancelled' } }, row.pageId ? findSchedulePage(ctx.db, ctx.siteId, row.pageId) : undefined, siteZone(ctx))
}

/** Pending rows for a page, in the caller's transaction. binPage uses this so a binned page cannot still go live. */
export function cancelPendingForPage(ctx: ServiceCtx, pageId: string, actor: ActingAs, reason: string): void {
  for (const row of pendingSchedulesForPage(ctx.db, ctx.siteId, pageId)) closeRow(ctx, actor, row, 'cancelled', reason)
}

function cancelTokenHere(ctx: ServiceCtx, tokenId: string, actor: ActingAs): number {
  const rows = pendingSchedulesForToken(ctx.db, ctx.siteId, tokenId)
  for (const row of rows) closeRow(ctx, actor, row, 'cancelled', 'token_revoked')
  return rows.length
}

function cancelTokenElsewhere(tokenId: string, actor: ActingAs, currentSiteId: string): number {
  const ms = useMultisite()
  if (!ms) return 0
  let cancelled = 0
  for (const site of activeSites(ms.install)) {
    if (site.id === currentSiteId) continue
    try {
      const ctx = ms.pool.get(site).ctx()
      cancelled += inTx(ctx, () => cancelTokenHere(ctx, tokenId, actor))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(JSON.stringify({ level: 'error', msg: 'cancel schedules for revoked token', siteId: site.id, error: message }))
    }
  }
  return cancelled
}

/**
 * Cancel this token's pending schedules, then the caller revokes the token.
 * The token row is in install.db and the schedules are in each site file, so the writes are sequential.
 * A site this loop misses is skipped at fire time with token_revoked.
 */
export function cancelPendingForToken(ctx: ServiceCtx, tokenId: string, actor: ActingAs): number {
  const here = inTx(ctx, () => cancelTokenHere(ctx, tokenId, actor))
  return here + cancelTokenElsewhere(tokenId, actor, ctx.siteId)
}

export function undoCreatedSchedule(ctx: ServiceCtx, actor: ActingAs, id: string): void {
  const row = findSchedule(ctx.db, ctx.siteId, id)
  if (!row || row.status !== 'scheduled') {
    throw new AppError('invalid_state', 'That schedule has already run. Undo the publish, or unpublish the page.')
  }
  inTx(ctx, () => closeRow(ctx, actor, row, 'cancelled', 'undone'))
}

export function restoreCancelledSchedule(ctx: ServiceCtx, actor: ActingAs, id: string): void {
  const row = findSchedule(ctx.db, ctx.siteId, id)
  if (!row || row.status !== 'cancelled') throw new AppError('invalid_state', 'That schedule is not cancelled.')
  if (new Date(row.runAt).getTime() <= ctx.now().getTime()) {
    throw new AppError('invalid_state', 'That time has passed, so the schedule was not put back.')
  }
  if (row.pageId && findPendingSchedule(ctx.db, ctx.siteId, row.pageId, row.kind)) {
    throw new AppError('invalid_state', 'A schedule of that kind is already set.')
  }
  inTx(ctx, () => {
    const jobId = enqueueJob(ctx, 'fire_schedule', { scheduleId: row.id }, { runAt: new Date(row.runAt), createdBy: row.createdBy })
    updateSchedule(ctx.db, ctx.siteId, row.id, { status: 'scheduled', jobId, finishedAt: null, result: null })
    audit(ctx, actor, 'schedule.created', pageTarget(row), { scheduleId: row.id, restored: true })
  })
}

/** Mark a schedule finished. The caller wraps this in the same transaction as the publish it records. */
export function finishSchedule(
  ctx: ServiceCtx,
  actor: ActingAs | 'system',
  row: ScheduleRow,
  status: 'done' | 'skipped' | 'failed',
  result: Record<string, unknown>,
): void {
  updateSchedule(ctx.db, ctx.siteId, row.id, { status, result, finishedAt: iso(ctx) })
  const action = status === 'done' ? 'schedule.fired' : status === 'failed' ? 'schedule.failed' : 'schedule.skipped'
  audit(ctx, actor, action, pageTarget(row), { scheduleId: row.id, ...result })
}
