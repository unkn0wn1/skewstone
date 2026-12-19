// Run a due schedule: publish or unpublish the current draft, or skip, fail, or wait.
import { manageDenial } from '../../../shared/agent/rules'
import { SCHEDULE_DEFER_LONG_MS, SCHEDULE_DEFER_SHORT_MS } from '../../../shared/budgets'
import { hasAddress } from '../address'
import { openOwnedContentChange, pageHasPendingDraft, publishOwnedChangeOr } from '../agent/changes'
import { contentDenialUnscoped } from '../agent/discovery'
import { assertCanPublish, takeCall } from '../agent/limits'
import type { Principal } from '../agent/principal'
import { tokenById, usableOn, type AgentTokenRow } from '../agent/token-store'
import { decideTokenExpiry } from '../agent/token-expiry'
import { agentsPaused, tokenRules } from '../agent/tokens'
import { actorFor } from '../multisite/principal'
import { installOf } from '../install-db'
import { siteStatus } from '../../repos/install-sites'
import { findSchedule, findSchedulePage, type SchedulePage, type ScheduleRow } from '../../repos/schedules'
import type { ActingAs, ServiceCtx } from '../context'
import { inTx } from '../context'
import { AppError } from '../errors'
import { DeferJob, type Job, type JobHandler } from '../jobs'
import { notify } from '../notify'
import { unpublishPage } from '../publish'
import { publishPage } from '../publish-now'
import { finishSchedule } from './schedule'
import { fireListingsRebuild } from '../page-list-refresh'

export function createFireScheduleHandler(): JobHandler {
  return { run: (ctx, job) => fireSchedule(ctx, job) }
}

function scheduleIdOf(job: Job): string {
  const id = job.payload.scheduleId
  return typeof id === 'string' ? id : ''
}

function person(ctx: ServiceCtx, userId: string): ActingAs | null {
  return actorFor(ctx, userId)
}

function settle(ctx: ServiceCtx, row: ScheduleRow, status: 'skipped' | 'failed', reason: string): Record<string, unknown> {
  const actor = person(ctx, row.createdBy) ?? 'system'
  inTx(ctx, () => {
    finishSchedule(ctx, actor, row, status, { reason })
    if (status === 'failed' && row.pageId) {
      notify(ctx, [row.createdBy], 'publish_failed', `A scheduled change to this page did not run. ${reason}`, { type: 'page', id: row.pageId })
    }
  })
  return { scheduleId: row.id, status, reason }
}

function siteIsOpen(ctx: ServiceCtx): void {
  const status = siteStatus(installOf(ctx), ctx.siteId)
  if (status && status !== 'active') throw new DeferJob(SCHEDULE_DEFER_LONG_MS)
}

function tokenMayAct(ctx: ServiceCtx, row: ScheduleRow, token: AgentTokenRow): boolean {
  if (!usableOn(token, ctx.siteId) || token.access !== 'draft') return false
  const rules = tokenRules(token)
  if (row.kind === 'unpublish_page') return !manageDenial(rules, 'manage_pages')
  return !contentDenialUnscoped(rules, 'edit_sections')
}

function tokenGate(ctx: ServiceCtx, row: ScheduleRow): { token: AgentTokenRow } | { done: Record<string, unknown> } {
  const token = tokenById(installOf(ctx), row.tokenId!)
  if (!token || token.status === 'revoked') return { done: settle(ctx, row, 'skipped', 'token_revoked') }
  if (decideTokenExpiry(ctx.now(), token.expiresAt).expired) return { done: settle(ctx, row, 'skipped', 'token_expired') }
  if (token.status === 'paused' || agentsPaused(ctx)) throw new DeferJob(SCHEDULE_DEFER_LONG_MS)
  if (!tokenMayAct(ctx, row, token)) return { done: settle(ctx, row, 'skipped', 'no_longer_allowed') }
  try {
    assertCanPublish(ctx, token)
  } catch (error) {
    if (error instanceof AppError && error.code === 'rate_limited') throw new DeferJob(SCHEDULE_DEFER_SHORT_MS)
    throw error
  }
  return { token }
}

function blocked(ctx: ServiceCtx, row: ScheduleRow, page: SchedulePage, principal: Principal): { status: 'skipped' | 'failed'; reason: string } | null {
  if (row.kind === 'unpublish_page') {
    if (page.isSystem) return { status: 'failed', reason: "System pages can't be taken offline." }
    if (!page.publishedVersionId) return { status: 'skipped', reason: 'already_offline' }
    return null
  }
  if (row.kind !== 'publish_page') return { status: 'failed', reason: 'This schedule has a kind the worker does not run.' }
  if (!hasAddress(page)) return { status: 'failed', reason: 'This page has no address yet, so it cannot be published.' }
  if (!pageHasPendingDraft(ctx, page) && !openOwnedContentChange(ctx, principal, { type: 'page', id: page.id })) {
    return { status: 'skipped', reason: 'already_live' }
  }
  return null
}

function principalFor(actor: ActingAs, token: AgentTokenRow | null): Principal {
  if (!token) return { actor, via: 'gui' }
  return { actor: { ...actor, agent: { tokenId: token.id, tokenName: token.name } }, via: 'mcp', tokenId: token.id }
}

function runPublish(ctx: ServiceCtx, row: ScheduleRow, actor: ActingAs, token: AgentTokenRow | null): string {
  const pageId = row.pageId!
  const principal = principalFor(actor, token)
  const how = { note: row.note ?? undefined, overrideReason: row.overrideReason ?? undefined }
  const basis = `Scheduled by ${actor.id}.`
  if (row.kind === 'unpublish_page') return unpublishPage(ctx, principal.actor, pageId, row.redirectTo, basis).jobId
  return publishOwnedChangeOr(ctx, principal, { type: 'page', id: pageId }, how, () => publishPage(ctx, principal.actor, pageId, { ...how, basis })).jobId
}

function publishAndMark(ctx: ServiceCtx, row: ScheduleRow, actor: ActingAs, token: AgentTokenRow | null): Record<string, unknown> {
  return inTx(ctx, () => {
    const fresh = findSchedule(ctx.db, ctx.siteId, row.id)
    if (!fresh || fresh.status !== 'scheduled' || fresh.jobId !== row.jobId) return { scheduleId: row.id, skipped: 'stale' }
    const publishJobId = runPublish(ctx, row, actor, token)
    finishSchedule(ctx, token ? principalFor(actor, token).actor : actor, row, 'done', { reason: 'fired', publishJobId })
    if (token) takeCall(ctx, token, 'publish')
    return { scheduleId: row.id, status: 'done', publishJobId }
  })
}

function recover(ctx: ServiceCtx, row: ScheduleRow, error: unknown): Record<string, unknown> {
  if (error instanceof DeferJob) throw error
  if (error instanceof AppError && error.code === 'forbidden') return settle(ctx, row, 'skipped', 'no_longer_allowed')
  if (error instanceof AppError && error.code === 'rule_denied') return settle(ctx, row, 'skipped', 'no_longer_allowed')
  if (error instanceof AppError && error.code === 'invalid_state' && error.message.includes('being published')) throw new DeferJob(SCHEDULE_DEFER_SHORT_MS)
  if (error instanceof AppError && (error.code === 'validation_failed' || error.code === 'invalid_state')) return settle(ctx, row, 'failed', error.message)
  throw error
}

function due(ctx: ServiceCtx, job: Job): ScheduleRow | { skipped: string; publishJobId?: string } {
  const id = scheduleIdOf(job)
  if (!id) return { skipped: 'missing' }
  const row = findSchedule(ctx.db, ctx.siteId, id)
  if (!row || row.status !== 'scheduled') return { skipped: row?.status ?? 'missing' }
  if (row.jobId !== job.id) return { skipped: 'stale' }
  const queued = row.result?.publishJobId
  if (typeof queued === 'string') {
    finishSchedule(ctx, person(ctx, row.createdBy) ?? 'system', row, 'done', { reason: 'fired', publishJobId: queued })
    return { skipped: 'already_queued', publishJobId: queued }
  }
  return row
}

function needsPage(row: ScheduleRow): boolean {
  return row.kind === 'publish_page' || row.kind === 'unpublish_page'
}

export function fireSchedule(ctx: ServiceCtx, job: Job): Record<string, unknown> {
  const row = due(ctx, job)
  if (!('pageId' in row)) return row
  siteIsOpen(ctx)
  if (row.kind === 'rebuild_listings') return fireListingsRebuild(ctx, row)
  if (needsPage(row) && !row.pageId) return settle(ctx, row, 'failed', 'This schedule has no page.')
  const gated = row.tokenId ? tokenGate(ctx, row) : { token: null }
  if ('done' in gated) return gated.done
  const token = gated.token
  const page = findSchedulePage(ctx.db, ctx.siteId, row.pageId!)
  if (!page || page.deletedAt) return settle(ctx, row, 'skipped', 'page_gone')
  if (page.workflowState === 'approved') throw new DeferJob(SCHEDULE_DEFER_SHORT_MS)
  const actor = person(ctx, row.createdBy)
  if (!actor) return settle(ctx, row, 'skipped', 'no_longer_allowed')
  const stop = blocked(ctx, row, page, principalFor(actor, token))
  if (stop) return settle(ctx, row, stop.status, stop.reason)
  try {
    return publishAndMark(ctx, row, actor, token)
  } catch (error) {
    return recover(ctx, row, error)
  }
}
