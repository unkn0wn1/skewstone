import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, requireActor } from '../../../../utils/api'

// The secret is in this response once and never again. Only its hash is stored.
export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  return invoke(ctx, guiPrincipal(requireActor(event)), 'create_token', body)
})
