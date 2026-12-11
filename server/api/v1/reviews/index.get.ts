import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseQuery, requireActor } from '../../../utils/api'
import { z } from 'zod'
import { REVIEW_STATES } from '../../../../shared/workflow'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_reviews', parseQuery(event, z.object({ state: z.enum(REVIEW_STATES).optional() }))),
)
