import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'suggest_media_alt', { media_id: param(event, 'id') }),
)
