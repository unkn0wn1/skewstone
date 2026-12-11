import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, parseQuery, requireActor } from '../../../../utils/api'
import { z } from 'zod'
import { AGENT_CHANGE_STATUSES } from '../../../../db/schema'

const query = z.object({ status: z.enum(AGENT_CHANGE_STATUSES).optional(), tokenId: z.string().max(80).optional(), limit: z.coerce.number().int().min(1).max(200).optional() })

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_agent_changes', parseQuery(event, query)),
)
