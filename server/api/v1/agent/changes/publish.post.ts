import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../../utils/api'
import { z } from 'zod'

const schema = z.object({ change_ids: z.array(z.string().trim().min(1).max(80)).min(1).max(50), note: z.string().trim().max(500).optional() })

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'publish_changes', await parseBody(event, schema)),
)
