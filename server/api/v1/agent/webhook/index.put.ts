import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, requireActor } from '../../../../utils/api'

// Save the alert address, the events and (write-only) the signing secret. The service checks every field.
export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  return invoke(ctx, guiPrincipal(requireActor(event)), 'set_agent_alerts', body)
})
