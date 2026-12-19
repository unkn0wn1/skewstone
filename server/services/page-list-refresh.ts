// Nightly redraw of pages that contain a Page list, so expired pins and past events drop without an edit.
import { newId } from '../../shared/ids'
import { PAGE_LIST_REBUILD_HOUR, SCHEDULE_DEFER_SHORT_MS } from '../../shared/budgets'
import { readSettings } from '../../shared/settings'
import { wallInZone, zonedWallToUtc } from '../../shared/zoned-time'
import { findSiteSettings } from '../repos/sites'
import { hasOpenJob, insertBuildingRelease, markReleaseLive } from '../repos/listing-refresh'
import { findPendingListingRebuild, insertSchedule, type ScheduleRow } from '../repos/schedules'
import { inTx, type ServiceCtx } from './context'
import { DeferJob, enqueueJob, type JobHandler } from './jobs'
import { currentRelease, type ReleaseWriter } from './publish'
import { pageListPageIds } from './render'
import { finishSchedule, siteZone } from './schedules/schedule'

/** The next 03:00 in the site zone. A spring-forward gap at 03:00 uses 04:00. */
export function nextListRebuildAt(now: Date, zone: string): Date {
  const day = wallInZone(now, zone).slice(0, 10)
  for (const extra of [0, 1, 2]) {
    const date = extra === 0 ? day : dayPlus(day, extra)
    const at = atHour(zone, date, PAGE_LIST_REBUILD_HOUR) ?? atHour(zone, date, PAGE_LIST_REBUILD_HOUR + 1)
    if (at && at.getTime() > now.getTime()) return at
  }
  throw new Error('Could not choose the next listing rebuild.')
}

function dayPlus(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number)
  const next = new Date(Date.UTC(year!, (month ?? 1) - 1, (date ?? 1) + days))
  const y = next.getUTCFullYear()
  const m = String(next.getUTCMonth() + 1).padStart(2, '0')
  const d = String(next.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function atHour(zone: string, day: string, hour: number): Date | null {
  const parsed = zonedWallToUtc(zone, `${day}T${String(hour).padStart(2, '0')}:00`)
  return parsed.ok ? parsed.at : null
}

/** First night: only once the site has a live release, and only one pending row. */
export function ensureListingsScheduled(ctx: ServiceCtx): string | null {
  if (!currentRelease(ctx)) return null
  return queueNextListingsNight(ctx)
}

/** Next 03:00, unless a rebuild is already scheduled. Used after a refresh succeeds, is skipped, or fails for good. */
export function queueNextListingsNight(ctx: ServiceCtx): string | null {
  if (findPendingListingRebuild(ctx.db, ctx.siteId)) return null
  return insertListingsSchedule(ctx, nextListRebuildAt(ctx.now(), siteZone(ctx)))
}

function insertListingsSchedule(ctx: ServiceCtx, at: Date): string {
  const id = newId('schedule', ctx.now().getTime())
  const jobId = enqueueJob(ctx, 'fire_schedule', { scheduleId: id }, { runAt: at, createdBy: 'system' })
  const row: ScheduleRow = {
    id,
    siteId: ctx.siteId,
    kind: 'rebuild_listings',
    pageId: null,
    runAt: at.toISOString(),
    status: 'scheduled',
    jobId,
    createdBy: 'system',
    tokenId: null,
    note: null,
    overrideReason: null,
    redirectTo: null,
    draftRevision: null,
    result: null,
    createdAt: ctx.now().toISOString(),
    finishedAt: null,
  }
  insertSchedule(ctx.db, row)
  return id
}

/**
 * A `rebuild_listings` row has no person and no token. It enqueues the render and marks itself done.
 * If a refresh is already queued or running, it does not enqueue another; that job queues the next night.
 */
export function fireListingsRebuild(ctx: ServiceCtx, row: ScheduleRow): Record<string, unknown> {
  if (!jobOpen(ctx, 'page_list_refresh')) {
    const jobId = enqueueJob(ctx, 'page_list_refresh', {}, { createdBy: 'system' })
    finishSchedule(ctx, 'system', row, 'done', { reason: 'fired', refreshJobId: jobId })
    return { scheduleId: row.id, status: 'done', refreshJobId: jobId }
  }
  finishSchedule(ctx, 'system', row, 'done', { reason: 'already_queued' })
  return { scheduleId: row.id, status: 'done', queued: false }
}

export function createPageListRefreshHandler(writer: ReleaseWriter): JobHandler {
  return {
    async run(ctx) {
      if (jobOpen(ctx, 'publish', ['running'])) throw new DeferJob(SCHEDULE_DEFER_SHORT_MS)
      const live = currentRelease(ctx)
      const ids = live ? pageListPageIds(ctx, live.manifest) : []
      if (!live || ids.length === 0) {
        queueNextListingsNight(ctx)
        return { skipped: true }
      }
      const releaseId = await writeListingRelease(ctx, writer, live.id, live.manifest, ids)
      queueNextListingsNight(ctx)
      return { releaseId, pages: ids.length }
    },
    onFinalFailure(ctx) {
      queueNextListingsNight(ctx)
    },
  }
}

async function writeListingRelease(
  ctx: ServiceCtx,
  writer: ReleaseWriter,
  previousId: string,
  manifest: NonNullable<ReturnType<typeof currentRelease>>['manifest'],
  ids: string[],
): Promise<string> {
  const releaseId = newId('release', ctx.now().getTime())
  const copy = structuredClone(manifest)
  insertBuildingRelease(ctx.db, { id: releaseId, siteId: ctx.siteId, manifest: copy, createdBy: 'system', createdAt: ctx.now().toISOString() })
  await writer.writeRelease({ ctx, releaseId, previousReleaseId: previousId, manifest: copy, changedPageIds: ids, changedSitePartIds: [], removedPaths: [] })
  await writer.switchCurrent(releaseId)
  inTx(ctx, () => {
    markReleaseLive(ctx.db, previousId, releaseId, ctx.now().toISOString())
    enqueueJob(ctx, 'purge_cache', { tags: refreshPurgeTags(ctx, ids) })
  })
  return releaseId
}

function jobOpen(ctx: ServiceCtx, kind: 'publish' | 'page_list_refresh', states: readonly ('queued' | 'running')[] = ['queued', 'running']): boolean {
  return hasOpenJob(ctx.db, ctx.siteId, kind, states)
}

function refreshPurgeTags(ctx: ServiceCtx, ids: string[]): string[] {
  const tags = [...ids.map((id) => `page-${id}`), 'shell', 'feeds']
  return readSettings(findSiteSettings(ctx.db, ctx.siteId)).search.enabled ? [...tags, 'search'] : tags
}
