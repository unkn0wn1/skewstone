import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../../../utils/api'

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  return invoke(ctx, guiPrincipal(requireActor(event)), 'approve_soul_proposal', { ...body, proposal_id: param(event, 'id') })
})
