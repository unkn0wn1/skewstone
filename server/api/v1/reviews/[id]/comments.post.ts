import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, parseBody, requireActor } from '../../../../utils/api'
import { z } from 'zod'

export default defineApi(async (event, ctx) => {
  const body = await parseBody(event, z.object({ body: z.string().trim().min(1).max(2000), blockId: z.string().max(32).optional() }))
  return invoke(ctx, guiPrincipal(requireActor(event)), 'add_review_comment', { review_id: param(event, 'id'), ...body })
})
