import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

/** Any signed-in user. Install stays on the settings routes / multipart POST. */
export default defineApi((event, ctx) => invoke(ctx, guiPrincipal(requireActor(event)), 'plugin_catalog', {}))
