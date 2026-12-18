import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  const reason = typeof body.reason === 'string' && body.reason.trim().length >= 5 ? body.reason.trim() : 'Cancelled in the page editor.'
  return invoke(ctx, guiPrincipal(requireActor(event)), 'cancel_page_schedule', { schedule_id: param(event, 'scheduleId'), reason })
})
