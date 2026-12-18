import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi(async (event, ctx) => invoke(ctx, guiPrincipal(requireActor(event)), 'list_page_schedules', { page_id: param(event, 'id') }))
