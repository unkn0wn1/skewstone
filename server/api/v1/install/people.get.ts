import { getQuery } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

export default defineApi((event, ctx) => {
  const siteId = getQuery(event).site_id
  return invoke(ctx, guiPrincipal(requireActor(event)), 'list_people', typeof siteId === 'string' ? { site_id: siteId } : {})
})
