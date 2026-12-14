import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

// Start from a kit, and From a kit page. The same import_kit_media op an agent calls.
export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  return invoke(ctx, guiPrincipal(requireActor(event)), 'import_kit_media', body)
})
