import { createReadStream, statSync } from 'node:fs'
import { getRequestHeader, sendStream, setResponseHeader, setResponseStatus } from 'h3'
import { notFound } from '../../../../services/errors'
import { resolvePreviewMediaFile } from '../../../../services/preview-media'
import { defineApi, param, requireCan } from '../../../../utils/api'
import { mediaDirOf } from '../../../../services/multisite/site-paths'
import { SVG_CSP } from '../../../../../shared/svg-sanitize'

// A rendition file by its published name (/media/<name> on the public site), for builder previews.
// The screenshot camera resolves the same file through resolvePreviewMediaFile.
export default defineApi((event, ctx) => {
  requireCan(event, 'page.read')
  const name = param(event, 'name')
  const found = resolvePreviewMediaFile(mediaDirOf(ctx), name)
  if (!found) throw notFound('That file')
  const st = statSync(found.path)
  const etag = `"${name}-${st.size}-${Math.floor(st.mtimeMs)}"`
  setResponseHeader(event, 'cache-control', 'private, no-cache')
  setResponseHeader(event, 'etag', etag)
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  if (getRequestHeader(event, 'if-none-match') === etag) {
    setResponseStatus(event, 304)
    return undefined
  }
  setResponseHeader(event, 'content-type', found.mime)
  if (found.attachment) setResponseHeader(event, 'content-disposition', 'attachment')
  if (found.mime === 'image/svg+xml') setResponseHeader(event, 'content-security-policy', SVG_CSP)
  return sendStream(event, createReadStream(found.path))
})
