// Preview links, public side (G12). A 43-character /s/<secret> is answered on the builder host
// and on the preview host. nginx drops cookies and authorization and sends X-Skewstone-Surface: preview.
// Any other /s/ path on the builder is not this route.
import { defineEventHandler, getQuery, getRequestHeader, getRouterParam, setResponseHeader, setResponseStatus } from 'h3'
import { ENDED, servePreviewHostRequest } from '../../services/preview-share'
import { clientIp } from '../../utils/client-ip'
import { useServiceCtx } from '../../utils/state'

const PREVIEW_SURFACE_HEADER = 'x-skewstone-surface'

export default defineEventHandler(async (event) => {
  const onPreviewHost = getRequestHeader(event, PREVIEW_SURFACE_HEADER) === 'preview'
  const method = event.method
  const rest = getRouterParam(event, 'path') ?? ''
  const onPreview = onPreviewHost && (method === 'GET' || method === 'HEAD')
  const ctx = onPreview ? useServiceCtx(event) : null
  const res = !ctx
    ? ENDED()
    : await servePreviewHostRequest(
        ctx,
        {
          rest,
          page: typeof getQuery(event).page === 'string' ? (getQuery(event).page as string) : null,
          ip: clientIp(event),
        },
        event,
      )
  setResponseStatus(event, res.status)
  for (const [k, v] of Object.entries(res.headers)) setResponseHeader(event, k, v)
  return method === 'HEAD' ? '' : res.body
})
