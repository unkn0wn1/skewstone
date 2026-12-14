import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireSessionActor } from '../../../utils/api'

// Also answers for someone with no role on this site: the list is the sites they can open.
export default defineApi((event, ctx) => invoke(ctx, guiPrincipal(requireSessionActor(event)), 'list_sites', {}))
