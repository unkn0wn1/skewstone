import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'restore_deleted_media', { media_id: param(event, 'id') }),
)
