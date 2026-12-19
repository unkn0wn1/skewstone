// Input schemas shared by the defined operations and the legacy tool doors.
import { z } from 'zod'
import { reason } from '../agent/schemas'

const pageId = z.string().trim().min(1).max(80).meta({ description: 'The page id from get_page.', examples: ['pg_01K'] })
const at = z.string().trim().meta({ description: 'When, in the site time zone, as YYYY-MM-DDTHH:mm. Not UTC. list_page_schedules returns the zone.', examples: ['2026-12-21T09:00'] })
const note = z.string().trim().max(1000).optional().meta({ description: 'Optional note stored with the schedule and the publish record.' })
const overrideReason = z.string().trim().min(5).max(500).optional().meta({ description: 'Why a blocking check may be overridden when the time comes. Omit to let a failing check stop the schedule.' })

export const schedulePublishInput = z.object({ page_id: pageId, at, note, override_reason: overrideReason, reason }).strict()
export const scheduleUnpublishInput = schedulePublishInput.extend({
  redirect_to: z.string().trim().max(500).nullable().optional().meta({ description: 'Where the old address sends people, or null.' }),
}).strict()
export const cancelScheduleInput = z.object({
  schedule_id: z.string().trim().min(1).max(80).meta({ description: 'The schedule_id from list_page_schedules.', examples: ['sch_01K'] }),
  reason,
}).strict()
export const listSchedulesInput = z.object({ page_id: pageId }).strict()

export type SchedulePublishInput = z.infer<typeof schedulePublishInput>
export type ScheduleUnpublishInput = z.infer<typeof scheduleUnpublishInput>
export type CancelScheduleInput = z.infer<typeof cancelScheduleInput>
export type ListSchedulesInput = z.infer<typeof listSchedulesInput>
