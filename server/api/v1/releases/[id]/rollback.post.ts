import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, parseBody, requireActor } from '../../../../utils/api'
import { z } from 'zod'

export default defineApi(async (event, ctx) => {
  const { reason } = await parseBody(event, z.object({ reason: z.string().trim().min(5).max(500) }))
  return invoke(ctx, guiPrincipal(requireActor(event)), 'rollback_site', { release_id: param(event, 'id'), reason })
})
