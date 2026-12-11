import { guiPrincipal, invoke } from '../../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'preview_agent_change', { change_id: param(event, 'id') }),
)
