import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseQuery, requireActor } from '../../../utils/api'
import { z } from 'zod'

const schema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  tokenId: z.string().max(80).optional(),
})

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_agent_audit', parseQuery(event, schema)),
)
