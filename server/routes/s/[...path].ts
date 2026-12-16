// Preview links, public side (G12). Only answered on the preview host: nginx sends X-Skewstone-Surface: preview there,
// drops cookies, and overwrites the header on the builder host, which also refuses /s/ outright.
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
    : await servePreviewHostRequest(ctx, {
        rest,
        page: typeof getQuery(event).page === 'string' ? (getQuery(event).page as string) : null,
        ip: clientIp(event),
      })
  setResponseStatus(event, res.status)
  for (const [k, v] of Object.entries(res.headers)) setResponseHeader(event, k, v)
  return method === 'HEAD' ? '' : res.body
})
