import { getQuery } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

export default defineApi((event, ctx) => {
  const banner = getQuery(event).banner
  return invoke(ctx, guiPrincipal(requireActor(event)), 'list_backups', banner ? { banner: true } : {})
})
