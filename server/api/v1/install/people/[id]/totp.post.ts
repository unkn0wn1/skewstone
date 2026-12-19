import { guiPrincipal, invoke } from '../../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../../utils/api'

export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'reset_user_totp', { user_id: param(event, 'id'), reason: 'Reset two-factor from Global.' }),
)
