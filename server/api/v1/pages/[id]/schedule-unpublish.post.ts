import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

function reasonOf(body: Record<string, unknown>): string {
  return typeof body.reason === 'string' && body.reason.trim().length >= 5 ? body.reason.trim() : 'Scheduled in the page editor.'
}

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  const override = typeof body.override_reason === 'string' ? body.override_reason : typeof body.overrideReason === 'string' ? body.overrideReason : undefined
  const redirect =
    (typeof body.redirect_to === 'string' || body.redirect_to === null ? body.redirect_to : undefined) ??
    (typeof body.redirectTo === 'string' || body.redirectTo === null ? body.redirectTo : undefined)
  return invoke(ctx, guiPrincipal(requireActor(event)), 'schedule_page_unpublish', {
    page_id: param(event, 'id'),
    at: body.at,
    ...(typeof body.note === 'string' ? { note: body.note } : {}),
    ...(override !== undefined ? { override_reason: override } : {}),
    ...(redirect !== undefined ? { redirect_to: redirect } : {}),
    reason: reasonOf(body),
  })
})
