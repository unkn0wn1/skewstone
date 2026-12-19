import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi } from '../../../../utils/api'

const ANON = { id: '', role: 'none' as const, isOperator: false }

export default defineApi((_event, ctx) => invoke(ctx, guiPrincipal(ANON), 'list_oidc_login_providers', {}))
