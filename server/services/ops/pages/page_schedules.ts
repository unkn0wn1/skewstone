// Schedule a page to go live or come offline, list those times, or cancel one.
import { findSchedule } from '../../../repos/schedules'
import { defineOperation, type Principal } from '../define'
import { cancelScheduleInput, listSchedulesInput, schedulePublishInput, scheduleUnpublishInput, type CancelScheduleInput, type ListSchedulesInput, type SchedulePublishInput, type ScheduleUnpublishInput } from '../../schedules/inputs'
import { cancelSchedule, listPageSchedules, parseScheduleAt, schedulePage, type ScheduleKind } from '../../schedules/schedule'
import { undoRecordedSchedule } from '../../schedules/undo'

function schedule(ctx: Parameters<typeof parseScheduleAt>[0], principal: Principal, kind: ScheduleKind, input: SchedulePublishInput, redirectTo?: string | null) {
  return schedulePage(ctx, principal.actor, {
    kind,
    pageId: input.page_id,
    at: parseScheduleAt(ctx, input.at),
    note: input.note,
    overrideReason: input.override_reason,
    redirectTo,
    tokenId: principal.tokenId ?? null,
    reason: input.reason,
  })
}

export const schedulePagePublish = defineOperation<SchedulePublishInput>()({
  name: 'schedule_page_publish',
  effect: 'write',
  demo: 'allow',
  input: schedulePublishInput,
  right: { kind: 'ladder', action: 'page.edit' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'schedule.created', targetType: 'page' },
  execute: (ctx, principal, input) => schedule(ctx, principal, 'publish_page', input),
  undo: (ctx, principal, input) => undoRecordedSchedule(ctx, principal.actor, 'schedule_page_publish', (raw) => raw.page_id === input.page_id && raw.at === input.at, input.reason),
})

export const schedulePageUnpublish = defineOperation<ScheduleUnpublishInput>()({
  name: 'schedule_page_unpublish',
  effect: 'write',
  demo: 'allow',
  input: scheduleUnpublishInput,
  right: { kind: 'ladder', action: 'page.unpublish' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'schedule.created', targetType: 'page' },
  execute: (ctx, principal, input) => schedule(ctx, principal, 'unpublish_page', input, input.redirect_to),
  undo: (ctx, principal, input) => undoRecordedSchedule(ctx, principal.actor, 'schedule_page_unpublish', (raw) => raw.page_id === input.page_id && raw.at === input.at, input.reason),
})

export const cancelPageSchedule = defineOperation<CancelScheduleInput>()({
  name: 'cancel_page_schedule',
  effect: 'write',
  demo: 'allow',
  input: cancelScheduleInput,
  right: { kind: 'ladder', action: 'page.edit' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'schedule.cancelled', targetType: 'page' },
  escalate: (ctx, input) => {
    if (!ctx) return null
    const row = findSchedule(ctx.db, ctx.siteId, input.schedule_id)
    return row?.kind === 'unpublish_page' ? 'page.unpublish' : null
  },
  execute: (ctx, principal, input) => cancelSchedule(ctx, principal.actor, input.schedule_id),
  undo: (ctx, principal, input) => undoRecordedSchedule(ctx, principal.actor, 'cancel_page_schedule', (raw) => raw.schedule_id === input.schedule_id, input.reason),
})

export const listPageSchedulesOp = defineOperation<ListSchedulesInput>()({
  name: 'list_page_schedules',
  effect: 'read',
  demo: 'allow',
  input: listSchedulesInput,
  right: { kind: 'ladder', action: 'page.read' },
  audit: { action: 'schedule.listed', targetType: 'page' },
  execute: (ctx, _principal, input) => listPageSchedules(ctx, input.page_id),
})
