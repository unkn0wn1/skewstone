import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../../utils/api'

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as { reason?: string }
  const reason = typeof body.reason === 'string' ? body.reason : 'Undone from the builder.'
  return invoke(ctx, guiPrincipal(requireActor(event)), 'admin_undo_change', { change_id: param(event, 'id'), reason })
})
