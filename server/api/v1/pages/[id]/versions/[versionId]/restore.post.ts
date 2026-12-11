import { guiPrincipal, invoke } from '../../../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'restore_page_version', {
    page_id: param(event, 'id'),
    version_id: param(event, 'versionId'),
  }),
)
