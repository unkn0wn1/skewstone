import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'delete_redirect', { redirect_id: param(event, 'id') }),
)
