// Real publish state for a job: queued behind a running publish, publishing now, or live.
import { findJob, lastPublishDurationMs, listPublishJobs } from '../repos/publish-jobs'
import { publishStatusMessage, type PublishLiveStatus } from '../../shared/publish-status'
import type { ServiceCtx } from './context'

export interface PublishStatusView {
  status: PublishLiveStatus
  jobId: string
  message: string
  estimateSeconds?: number
  check: string
}

function reviewPublish(payload: Record<string, unknown>): boolean {
  return typeof payload.reviewId === 'string' || Array.isArray(payload.reviewIds)
}

function estimateSeconds(ctx: ServiceCtx): number | undefined {
  const ms = lastPublishDurationMs(ctx.db, ctx.siteId)
  if (!ms) return undefined
  return Math.max(1, Math.ceil(ms / 1000))
}

/** Status of one publish job, after the request that queued it. */
export function publishStatusForJob(ctx: ServiceCtx, jobId: string, check = 'get_job'): PublishStatusView {
  const job = findJob(ctx.db, ctx.siteId, jobId)
  if (!job) return { status: 'publishing', jobId, message: publishStatusMessage('publishing'), check }
  const mergedInto = typeof job.payload.mergedInto === 'string' ? job.payload.mergedInto : ''
  if (mergedInto && mergedInto !== jobId) return publishStatusForJob(ctx, mergedInto, check)
  if (job.state === 'done') return { status: 'live', jobId, message: publishStatusMessage('live'), check }
  if (job.state === 'running') return { status: 'publishing', jobId, message: publishStatusMessage('publishing'), check }
  const running = listPublishJobs(ctx.db, ctx.siteId, ['running'])
  const busy = running.some((row) => row.id !== jobId)
  if (!busy) return { status: 'publishing', jobId, message: publishStatusMessage('publishing'), check }
  const estimate = estimateSeconds(ctx)
  return {
    status: 'queued',
    jobId,
    message: publishStatusMessage('queued', estimate),
    ...(estimate ? { estimateSeconds: estimate } : {}),
    check,
  }
}

/** Status across several jobs of one change. Live only when every job is done. */
export function publishStatusForJobs(ctx: ServiceCtx, jobIds: string[], check = 'get_change'): PublishStatusView {
  const views = jobIds.map((id) => publishStatusForJob(ctx, id, check))
  if (!views.length) return { status: 'publishing', jobId: '', message: publishStatusMessage('publishing'), check }
  if (views.every((v) => v.status === 'live')) return { ...views[0]!, status: 'live', message: publishStatusMessage('live'), check }
  const queued = views.find((v) => v.status === 'queued')
  if (queued) return queued
  return views.find((v) => v.status === 'publishing') ?? views[0]!
}

export function withPublishStatus<T extends { jobId: string }>(ctx: ServiceCtx, queued: T, check = 'get_job'): T & PublishStatusView {
  // Keep the job this caller started. A later merge still reports queued/publishing/live from the lead job.
  return { ...queued, ...publishStatusForJob(ctx, queued.jobId, check), jobId: queued.jobId }
}

export function isReviewPublishPayload(payload: Record<string, unknown>): boolean {
  return reviewPublish(payload)
}
