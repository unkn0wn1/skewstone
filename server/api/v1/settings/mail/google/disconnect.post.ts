import { guiPrincipal, invoke } from '../../../../../services/agent/operations'
import { defineApi, requireActor } from '../../../../../utils/api'

export default defineApi((event, ctx) => invoke(ctx, guiPrincipal(requireActor(event)), 'disconnect_google_mail', {}))
