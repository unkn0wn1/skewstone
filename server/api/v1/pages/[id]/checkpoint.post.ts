import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, parseBody, requireActor } from '../../../../utils/api'
import { z } from 'zod'

export default defineApi(async (event, ctx) => {
  const { summary } = await parseBody(event, z.object({ summary: z.string().trim().min(1).max(200) }))
  return invoke(ctx, guiPrincipal(requireActor(event)), 'checkpoint_page', { page_id: param(event, 'id'), summary })
})
