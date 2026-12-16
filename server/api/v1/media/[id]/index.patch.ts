import { readBody } from 'h3'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

// The inspector saves alt text and the focal point on one route. Each write is its own operation.
export default defineApi(async (event, ctx) => {
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as Record<string, unknown>
  const media_id = param(event, 'id')
  const principal = guiPrincipal(requireActor(event))
  const alt = 'alt' in body || 'decorative' in body
  const focal = 'focal' in body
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
      focal: body.focal,
      ...reason,
    })
  }
  if (!alt && !focal) return invoke(ctx, principal, 'set_alt_text', { media_id, ...reason })
  return result
})
