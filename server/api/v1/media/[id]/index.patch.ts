import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

// The inspector used to save alt and focal in one GUI op. Those writes are set_alt_text and
// set_media_focal_point. A click stores focal pixels (the GUI input). MCP still sends a percent.
export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  const media_id = param(event, 'id')
  const principal = guiPrincipal(requireActor(event))
  const alt = 'alt' in body || 'decorative' in body
  const focal = 'focalX' in body || 'focalY' in body
  const reason = 'reason' in body ? { reason: body.reason } : {}
  let result: unknown
  if (alt) {
    result = await invoke(ctx, principal, 'set_alt_text', {
      media_id,
      ...('alt' in body ? { alt: body.alt } : {}),
      ...('decorative' in body ? { decorative: body.decorative } : {}),
      ...reason,
    })
  }
  if (focal) {
    result = await invoke(ctx, principal, 'set_media_focal_point', {
      media_id,
      ...('focalX' in body ? { focalX: body.focalX } : {}),
      ...('focalY' in body ? { focalY: body.focalY } : {}),
    })
  }
  if (!alt && !focal) return invoke(ctx, principal, 'set_alt_text', { media_id, ...reason })
  return result
})
