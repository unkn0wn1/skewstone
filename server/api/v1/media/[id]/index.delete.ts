import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi(async (event, ctx) => {
  const raw = await readBody(event).catch(() => undefined)
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return invoke(ctx, guiPrincipal(requireActor(event)), 'delete_media', {
    media_id: param(event, 'id'),
    ...('reason' in body ? { reason: body.reason } : {}),
  })
})
