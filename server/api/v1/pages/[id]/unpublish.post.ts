import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  // Boundary alias: builder/tests historically sent redirectTo; registry + undo use redirect_to.
  const redirect_to =
    (typeof body.redirect_to === 'string' || body.redirect_to === null ? body.redirect_to : undefined) ??
    (typeof body.redirectTo === 'string' || body.redirectTo === null ? (body.redirectTo as string | null) : undefined)
  const { redirectTo: _drop, ...rest } = body
  return invoke(ctx, guiPrincipal(requireActor(event)), 'unpublish_page', {
    ...rest,
    page_id: param(event, 'id'),
    ...(redirect_to !== undefined ? { redirect_to } : {}),
  })
})
