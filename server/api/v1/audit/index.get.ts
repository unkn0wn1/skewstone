import { getQuery } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

export default defineApi((event, ctx) => {
  const q = getQuery(event)
  const body: Record<string, unknown> = {}
  for (const k of ['page', 'pageSize', 'targetType', 'targetId', 'actorId']) {
    if (q[k] !== undefined) body[k] = q[k]
  }
  return invoke(ctx, guiPrincipal(requireActor(event)), 'read_audit_log', body)
})
