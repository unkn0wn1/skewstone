import { getQuery } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_reviews', { ...getQuery<Record<string, unknown>>(event) }),
)