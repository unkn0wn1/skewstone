import { getQuery } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) => {
  const provider = getQuery(event).provider
  return invoke(ctx, guiPrincipal(requireActor(event)), 'list_ai_models', typeof provider === 'string' ? { provider } : {})
})
