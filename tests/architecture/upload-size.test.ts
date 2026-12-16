// The library multipart door and a token upload_media call share one size limit per kind.
import { mkdtempSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { createEvent, type H3Event } from 'h3'
import { describe, expect, it } from 'vitest'
import uploadRoute from '../../server/api/v1/media/index.post'
import { media } from '../../server/db/schema'
import { agentPrincipal, invoke } from '../../server/services/agent/operations'
import { authenticateAgent, createAgentToken, type SignedInAgent } from '../../server/services/agent/tokens'
import type { ActingAs, ServiceCtx } from '../../server/services/context'
import { MEDIA_MAX_BYTES } from '../../server/services/media'
import type { SiteRuntime } from '../../server/services/site-runtime'
import { DOCUMENT_MB_DEFAULT, VIDEO_MB_DEFAULT } from '../../shared/choices-media'
import { setup } from '../helpers'

const REASON = 'The owner sent this file.'
const SIZE = MEDIA_MAX_BYTES + 1024

type FileResult = { filename: string; status: string; error?: string; media?: { kind: string } }
type UploadBody = { results?: FileResult[]; error?: { message?: string } }

function stamp(kind: 'photo' | 'video' | 'document'): Buffer {
  const data = Buffer.alloc(SIZE)
  if (kind === 'photo') {
    data[0] = 0xff
    data[1] = 0xd8
    data[2] = 0xff
  } else if (kind === 'video') data.write('ftyp', 4)
  else data.write('%PDF', 0)
  return data
}

function formBody(filename: string, data: Buffer): Buffer {
  const boundary = '----skUploadCap'
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="reason"\r\n\r\n${REASON}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`)
  const tail = Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="done"\r\n\r\n\r\n--${boundary}--\r\n`)
  return Buffer.concat([head, data, tail])
}

function eventFor(runtime: SiteRuntime, actor: ActingAs, filename: string, data: Buffer): H3Event {
  const body = formBody(filename, data)
  const req = {
    method: 'POST',
    url: '/api/v1/media',
    headers: { 'content-type': 'multipart/form-data; boundary=----skUploadCap', 'content-length': String(body.length) },
    body,
  } as unknown as IncomingMessage
  const event = createEvent(req, { statusCode: 200 } as ServerResponse)
  event.context.actor = actor
  event.context.site = runtime
  return event
}

async function fileFrom(out: UploadBody, filename: string): Promise<FileResult> {
  const file = out.results?.find((item) => item.filename === filename)
  if (!file) throw new Error(`No file result for ${filename}: ${JSON.stringify(out)}`)
  return file
}

async function guiUpload(runtime: SiteRuntime, actor: ActingAs, filename: string, data: Buffer): Promise<FileResult> {
  const out = (await uploadRoute(eventFor(runtime, actor, filename, data))) as UploadBody
  return fileFrom(out, filename)
}

async function tokenUpload(ctx: ServiceCtx, agent: SignedInAgent, filename: string, data: Buffer): Promise<FileResult> {
  const out = (await invoke(ctx, agentPrincipal(agent, 'rest'), 'upload_media', {
    files: [{ filename, data_base64: data.toString('base64') }],
    reason: REASON,
  })) as UploadBody
  return fileFrom(out, filename)
}

function stored(ctx: ServiceCtx, filename: string) {
  return ctx.db.select().from(media).where(eq(media.filename, filename)).all().filter((row) => !row.deletedAt)
}

describe('upload size follows the kind on both doors', () => {
  it('refuses an oversized photo, accepts a video between the photo and video limits, and refuses an oversized document', async () => {
    expect(SIZE).toBeGreaterThan(MEDIA_MAX_BYTES)
    expect(SIZE).toBeGreaterThan(DOCUMENT_MB_DEFAULT * 1024 * 1024)
    expect(SIZE).toBeLessThan(VIDEO_MB_DEFAULT * 1024 * 1024)
    const gui = setup()
    const tokenSite = setup()
    const guiDir = mkdtempSync(join(tmpdir(), 'sb-upload-cap-'))
    const tokenDir = mkdtempSync(join(tmpdir(), 'sb-upload-cap-'))
    gui.runtime.paths.media = guiDir
    tokenSite.runtime.paths.media = tokenDir
    const made = createAgentToken(tokenSite.ctx, tokenSite.admin, { name: 'Uploader', access: 'draft', rules: [] })
    const agent = authenticateAgent(tokenSite.ctx, made.secret, null)
    try {
      const photo = stamp('photo')
      const guiPhoto = await guiUpload(gui.runtime, gui.publisher, 'over.jpg', photo)
      const tokenPhoto = await tokenUpload(tokenSite.ctx, agent, 'over.jpg', photo)
      expect(guiPhoto.status).toBe('failed')
      expect(tokenPhoto).toEqual(guiPhoto)
      expect(guiPhoto.error).toBe('That file is too big. The limit is 25 MB.')
      expect(stored(gui.ctx, 'over.jpg')).toHaveLength(0)
      expect(stored(tokenSite.ctx, 'over.jpg')).toHaveLength(0)

      const video = stamp('video')
      const guiVideo = await guiUpload(gui.runtime, gui.publisher, 'clip.mp4', video)
      const tokenVideo = await tokenUpload(tokenSite.ctx, agent, 'clip.mp4', video)
      expect(guiVideo).toMatchObject({ status: 'done', media: { kind: 'video' } })
      expect(tokenVideo).toMatchObject({ status: 'done', media: { kind: 'video' } })
      expect(stored(gui.ctx, 'clip.mp4')).toMatchObject([{ kind: 'video', bytes: SIZE }])
      expect(stored(tokenSite.ctx, 'clip.mp4')).toMatchObject([{ kind: 'video', bytes: SIZE }])

      const doc = stamp('document')
      const guiDoc = await guiUpload(gui.runtime, gui.publisher, 'notes.pdf', doc)
      const tokenDoc = await tokenUpload(tokenSite.ctx, agent, 'notes.pdf', doc)
      expect(guiDoc.status).toBe('failed')
      expect(tokenDoc).toEqual(guiDoc)
      expect(guiDoc.error).toBe('That file is too big. The limit is 25 MB.')
      expect(stored(gui.ctx, 'notes.pdf')).toHaveLength(0)
      expect(stored(tokenSite.ctx, 'notes.pdf')).toHaveLength(0)
    } finally {
      rmSync(guiDir, { recursive: true, force: true })
      rmSync(tokenDir, { recursive: true, force: true })
    }
  }, 60_000)
})
