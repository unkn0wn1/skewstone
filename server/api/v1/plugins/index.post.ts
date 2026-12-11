import { getRequestHeader, readMultipartFormData } from 'h3'
import { PLUGIN_ARCHIVE_MAX_BYTES } from '../../../../shared/plugins/limits'
import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { AppError } from '../../../services/errors'
import { defineApi, requireActor } from '../../../utils/api'

function formFlag(parts: { name?: string; data: Buffer }[] | undefined, name: string): boolean {
  const part = parts?.find((item) => item.name === name)
  if (!part?.data?.length) return false
  const text = Buffer.from(part.data).toString('utf8').trim().toLowerCase()
  return text === 'true' || text === '1' || text === 'on'
}

// Multipart parse only; install goes through invoke with archive buffer + flags.
export default defineApi(async (event, ctx) => {
  const actor = requireActor(event)
  const length = Number(getRequestHeader(event, 'content-length') ?? 0)
  if (length > PLUGIN_ARCHIVE_MAX_BYTES + 64 * 1024) {
    throw new AppError('validation_failed', 'That archive is too big.', [{ path: 'archive', message: 'That archive is too big.' }])
  }
  const parts = await readMultipartFormData(event)
  const archive = parts?.find((part) => part.name === 'archive')
  if (!archive?.data?.length) throw new AppError('validation_failed', 'Choose a plugin archive.', [{ path: 'archive', message: 'Choose a .tar.gz file.' }])
  if (archive.data.length > PLUGIN_ARCHIVE_MAX_BYTES) {
    throw new AppError('validation_failed', 'That archive is too big.', [{ path: 'archive', message: 'That archive is too big.' }])
  }
  const signature = parts?.find((part) => part.name === 'signature')
  if (signature?.data && signature.data.length > 16 * 1024) {
    throw new AppError('validation_failed', 'That signature file is too big.', [{ path: 'signature', message: 'That signature file is too big.' }])
  }
  return invoke(ctx, guiPrincipal(actor), 'install_plugin_archive', {
    archive: Buffer.from(archive.data),
    signature: signature?.data?.length ? Buffer.from(signature.data) : null,
    trustScripts: formFlag(parts, 'trustScripts'),
    confirmOrigins: formFlag(parts, 'confirmOrigins'),
  })
})
