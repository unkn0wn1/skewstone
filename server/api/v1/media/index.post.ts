import { getRequestHeader, readMultipartFormData } from 'h3'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { AppError } from '../../../services/errors'
import { uploadRequestCap } from '../../../services/media'
import { defineApi, requireActor } from '../../../utils/api'

type Part = { name?: string; filename?: string; data: Buffer }

function textPart(parts: Part[] | undefined, name: string): string | undefined {
  const part = parts?.find((item) => item.name === name && !item.filename)
  if (!part?.data.length) return undefined
  const text = Buffer.from(part.data).toString('utf8').trim()
  return text.length ? text : undefined
}

function booleanPart(text: string): boolean | string {
  const value = text.toLowerCase()
  if (value === 'true' || value === '1' || value === 'on') return true
  if (value === 'false' || value === '0' || value === 'off') return false
  return text
}

function focalPart(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/** The token input for one library file. A missing reason is left out so the operation refuses it. */
export function readUploadForm(parts: Part[] | undefined): { files: Record<string, unknown>[]; reason?: string } {
  const file = parts?.find((part) => part.name === 'file' && part.filename)
  if (!file?.filename) throw new AppError('validation_failed', 'Choose an image to upload.', [{ path: 'file', message: 'Needed.' }])
  const entry: Record<string, unknown> = {
    filename: file.filename,
    data_base64: Buffer.from(file.data).toString('base64'),
  }
  const alt = textPart(parts, 'alt')
  const decorative = textPart(parts, 'decorative')
  const focal = textPart(parts, 'focal')
  if (alt !== undefined) entry.alt = alt
  if (decorative !== undefined) entry.decorative = booleanPart(decorative)
  if (focal !== undefined) entry.focal = focalPart(focal)
  const reason = textPart(parts, 'reason')
  return { files: [entry], ...(reason !== undefined ? { reason } : {}) }
}

// Multipart parse and the transport size cap, then upload_media.
export default defineApi(async (event, ctx) => {
  const actor = requireActor(event)
  const length = Number(getRequestHeader(event, 'content-length') ?? 0)
  const cap = uploadRequestCap(ctx)
  if (length > cap + 64 * 1024) {
    const mb = Math.round(cap / (1024 * 1024))
    throw new AppError('validation_failed', `That file is too big. The limit is ${mb} MB.`, [{ path: 'file', message: 'Too big.' }])
  }
  const parts = await readMultipartFormData(event)
  return invoke(ctx, guiPrincipal(actor), 'upload_media', readUploadForm(parts))
})
