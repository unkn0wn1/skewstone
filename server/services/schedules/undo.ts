// Snapshot undo for schedule create and cancel. undo_change calls restore. The defined undo finds that row.
import type { ActingAs, ServiceCtx } from '../context'
import { AppError } from '../errors'
import { snapshotChanges } from '../../repos/snapshot-changes'
import { undoSnapshotChange } from '../agent/snapshot-changes'
import type { OperationUndo } from '../agent/undo'
import { restoreCancelledSchedule, undoCreatedSchedule } from './schedule'

function inputOf(snapshot: unknown): Record<string, unknown> {
  const body = snapshot as { input?: Record<string, unknown> } | null
  return body?.input ?? {}
}

export function undoRecordedSchedule(ctx: ServiceCtx, actor: ActingAs, title: string, match: (input: Record<string, unknown>) => boolean, reason: string) {
  const row = snapshotChanges(ctx.db, ctx.siteId, title).filter((item) => match(inputOf(item.snapshot))).at(-1)
  if (!row) throw new AppError('invalid_state', 'There is nothing to undo.')
  return undoSnapshotChange(ctx, row, { reason, actor })
}

export const scheduleCreateUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({}),
  after: (_ctx, _input, result) => ({ scheduleId: (result as { schedule: { schedule_id: string } }).schedule.schedule_id }),
  restore: (ctx, snap, actor) => {
    const id = (snap as { scheduleId?: string }).scheduleId
    if (!id) throw new AppError('invalid_state', 'There is nothing to undo.')
    undoCreatedSchedule(ctx, actor, id)
  },
}

export const cancelScheduleUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => ({ scheduleId: (input as { schedule_id?: string }).schedule_id ?? '' }),
  restore: (ctx, snap, actor) => {
    const id = (snap as { scheduleId?: string }).scheduleId
    if (!id) throw new AppError('invalid_state', 'There is nothing to undo.')
    restoreCancelledSchedule(ctx, actor, id)
  },
}
