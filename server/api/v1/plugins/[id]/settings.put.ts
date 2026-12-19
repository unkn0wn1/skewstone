import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The GUI sends `{ settings, confirmOrigins }`. A flat settings object still works. */
function settingsPayload(body: Record<string, unknown>): { settings: Record<string, unknown>; confirmOrigins: boolean } {
  const confirmOrigins = body.confirmOrigins === true || body.confirm_origins === true
  const rest = { ...body }
  delete rest.confirmOrigins
  delete rest.confirm_origins
  if (isRecord(rest.settings) && Object.keys(rest).length === 1) return { settings: rest.settings, confirmOrigins }
  return { settings: rest, confirmOrigins }
}

export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  const { settings, confirmOrigins } = settingsPayload(isRecord(body) ? body : {})
  return invoke(ctx, guiPrincipal(requireActor(event)), 'save_plugin_settings', {
    plugin_id: param(event, 'id'),
    settings,
    ...(confirmOrigins ? { confirmOrigins: true } : {}),
  })
})
