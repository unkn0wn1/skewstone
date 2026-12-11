import { getQuery } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) => {
  const actor = requireActor(event)
  const q = getQuery(event)
  return invoke(ctx, guiPrincipal(actor), 'list_page_ops', { page_id: param(event, 'id'), since: q.since })
})
