import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

export default defineApi(async (event, ctx) => {
  const actor = requireActor(event)
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  return invoke(ctx, guiPrincipal(actor), 'apply_page_ops', { ...body, page_id: param(event, 'id') })
})
