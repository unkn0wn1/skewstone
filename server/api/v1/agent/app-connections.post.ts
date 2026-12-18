import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

// Per site. Off stops app connections here and leaves bearer tokens, and the same connection on other sites, alone.
export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  const reason = typeof body.reason === 'string' && body.reason.trim().length >= 5 ? body.reason : 'Changed in Settings, Agents.'
  return invoke(ctx, guiPrincipal(requireActor(event)), 'set_app_connections', { enabled: body.enabled === true, reason })
})
