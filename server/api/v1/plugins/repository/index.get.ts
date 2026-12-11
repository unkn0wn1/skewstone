import { getQuery } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) => {
  const q = getQuery(event)
  const repoUrl = typeof q.repoUrl === 'string' ? q.repoUrl : undefined
  return invoke(ctx, guiPrincipal(requireActor(event)), 'list_plugin_repository', repoUrl ? { repoUrl } : {})
})
