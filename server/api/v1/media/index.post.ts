import { getRequestHeader, readMultipartFormData } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { AppError } from '../../../services/errors'
import { uploadRequestCap } from '../../../services/media'
import { defineApi, requireActor } from '../../../utils/api'

// Multipart parse only; upload goes through invoke with the file buffer.
export default defineApi(async (event, ctx) => {
  const actor = requireActor(event)
  const length = Number(getRequestHeader(event, 'content-length') ?? 0)
  const cap = uploadRequestCap(ctx)
  if (length > cap + 64 * 1024) {
    const mb = Math.round(cap / (1024 * 1024))
    throw new AppError('validation_failed', `That file is too big. The limit is ${mb} MB.`, [{ path: 'file', message: 'Too big.' }])
  }
  const parts = await readMultipartFormData(event)
  const file = parts?.find((p) => p.name === 'file' && p.filename)
  if (!file) throw new AppError('validation_failed', 'Choose an image to upload.', [{ path: 'file', message: 'Needed.' }])
  return invoke(ctx, guiPrincipal(actor), 'upload_media', { filename: file.filename!, data: Buffer.from(file.data) })
})
