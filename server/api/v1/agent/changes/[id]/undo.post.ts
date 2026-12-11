import { guiPrincipal, invoke } from '../../../../../services/agent/operations'
import { defineApi, param, parseBody, requireActor } from '../../../../../utils/api'
import { z } from 'zod'

export default defineApi(async (event, ctx) => {
  const { reason } = await parseBody(event, z.object({ reason: z.string().trim().min(5).max(500) }).strict())
  return invoke(ctx, guiPrincipal(requireActor(event)), 'admin_undo_agent_change', { change_id: param(event, 'id'), reason })
})
