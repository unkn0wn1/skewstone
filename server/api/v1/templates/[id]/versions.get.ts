import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'list_template_versions', { template_id: param(event, 'id') }),
)
