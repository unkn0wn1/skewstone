// upload_media is one invoke, one schema, a snapshot undo, and the upload audit.
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { auditEvents, changes, media } from '../../server/db/schema'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, inputJsonSchema, invoke } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { AppError } from '../../server/services/errors'
import { readUploadForm } from '../../server/api/v1/media/index.post'
import { uploadMedia } from '../../server/services/ops/media/upload_media'
import { authorise } from '../../server/services/policy/authorise'
import { world, type World } from '../agent-helpers'

const REASON = 'The owner asked for this.'
const ALT = 'A red square.'
const FOCAL = { x: 25, y: 30 }
const REFUSAL = "You don't have permission to do that."

type Shot = { media_id: string; filename: string; alt: string | null; decorative: boolean; kind: string; focal: { x: number; y: number } | null; status: string }
type Saved = {
  uploaded: number
  failed: number
  results: { filename: string; status: string; duplicate?: boolean; media: Shot; error?: string }[]
  next_steps: string[]
  site_content_notice?: string
}

function strip(value: Saved): Omit<Saved, 'site_content_notice'> {
  const { site_content_notice: _notice, ...rest } = value
  return rest
}

async function failure(fn: () => unknown): Promise<AppError> {
  try {
    await fn()
    expect.unreachable()
  } catch (error) {
    expect(error).toBeInstanceOf(AppError)
    return error as AppError
  }
  throw new Error('unreachable')
}

function png(red: number, width = 200, height = 100) {
  return sharp({ create: { width, height, channels: 3, background: { r: red, g: 40, b: 90 } } }).png().toBuffer()
}

async function body(red: number, extra: Record<string, unknown> = {}) {
  return {
    files: [{ filename: 'photo.png', data_base64: (await png(red)).toString('base64'), alt: ALT, focal: FOCAL, ...extra }],
    reason: REASON,
  }
}

function rowsNamed(w: World, filename: string) {
  return w.ctx.db.select().from(media).where(eq(media.filename, filename)).all()
}

function liveNamed(w: World, filename: string) {
  return rowsNamed(w, filename).filter((row) => !row.deletedAt)
}

function audits(w: World) {
  return w.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'agent.media.uploaded')).all()
}

function snapshots(w: World) {
  return w.ctx.db.select().from(changes).all().filter((item) => item.kind === 'snapshot' && item.title === 'upload_media')
}

describe('upload_media', () => {
  it('gives MCP, REST and the GUI the same library row', async () => {
    async function save(via: 'mcp' | 'rest' | 'gui') {
      const w = await world()
      const principal = via === 'gui' ? guiPrincipal(w.publisher) : agentPrincipal(w.agent, via)
      const saved = (await invoke(w.ctx, principal, 'upload_media', await body(via === 'gui' ? 12 : via === 'rest' ? 24 : 36))) as Saved
      const row = liveNamed(w, 'photo.png')[0]
      const written = audits(w).find((item) => item.targetId === row?.id)
      return {
        saved,
        id: row?.id,
        alt: row?.alt,
        focalX: row?.focalX,
        focalY: row?.focalY,
        targetType: written?.targetType,
        reason: (written?.details as { reason?: string } | null)?.reason,
        tokenId: (written?.details as { tokenId?: string | null } | null)?.tokenId ?? null,
        expectedToken: via === 'gui' ? null : principal.tokenId,
        snapToken: snapshots(w).at(-1)?.tokenId,
      }
    }
    const mcp = await save('mcp')
    const rest = await save('rest')
    const gui = await save('gui')
    const stored = {
      uploaded: 1,
      failed: 0,
      results: [{
        filename: 'photo.png',
        status: 'done',
        duplicate: false,
        media: expect.objectContaining({ filename: 'photo.png', alt: ALT, decorative: false, kind: 'image', focal: FOCAL, status: 'processing' }),
      }],
      next_steps: expect.any(Array),
    }
    expect(strip(mcp.saved)).toEqual(stored)
    expect(strip(rest.saved)).toEqual(stored)
    expect(strip(gui.saved)).toEqual(stored)
    expect(mcp.saved.results[0]!.media.media_id).toBe(mcp.id)
    expect(rest.saved.results[0]!.media.media_id).toBe(rest.id)
    expect(gui.saved.results[0]!.media.media_id).toBe(gui.id)
    expect(mcp.saved.site_content_notice).toBeTruthy()
    expect(rest.saved.site_content_notice).toBeTruthy()
    expect(gui.saved.site_content_notice).toBeUndefined()
    expect(mcp.alt).toBe(ALT)
    expect(rest.alt).toBe(ALT)
    expect(gui.alt).toBe(ALT)
    expect(mcp.focalX).toBe(50)
    expect(mcp.focalY).toBe(30)
    expect(rest.focalX).toBe(50)
    expect(gui.focalX).toBe(50)
    expect(gui.focalY).toBe(30)
    expect(mcp.targetType).toBe('media')
    expect(rest.targetType).toBe('media')
    expect(gui.targetType).toBe('media')
    expect(mcp.reason).toBe(REASON)
    expect(rest.reason).toBe(REASON)
    expect(gui.reason).toBe(REASON)
    expect(mcp.tokenId).toBe(mcp.expectedToken)
    expect(rest.tokenId).toBe(rest.expectedToken)
    expect(gui.tokenId).toBeNull()
    expect(mcp.snapToken).toBe(mcp.expectedToken)
    expect(rest.snapToken).toBe(rest.expectedToken)
    expect(gui.snapToken).toBeNull()
  }, 30_000)

  it('reads a multipart file into the token input and does not invent a reason', () => {
    const bytes = Buffer.from('photo-bytes')
    const parts = [
      { name: 'file', filename: 'hill.png', data: bytes },
      { name: 'reason', data: Buffer.from(' Uploaded hill.png in the media library ') },
      { name: 'alt', data: Buffer.from(' A green hill. ') },
      { name: 'decorative', data: Buffer.from('false') },
      { name: 'focal', data: Buffer.from('{"x":25,"y":30}') },
    ]
    expect(readUploadForm(parts)).toEqual({
      files: [{ filename: 'hill.png', data_base64: bytes.toString('base64'), alt: 'A green hill.', decorative: false, focal: { x: 25, y: 30 } }],
      reason: 'Uploaded hill.png in the media library',
    })
    expect(readUploadForm([{ name: 'file', filename: 'hill.png', data: bytes }])).toEqual({
      files: [{ filename: 'hill.png', data_base64: bytes.toString('base64') }],
    })
    expect(() => readUploadForm([])).toThrow(AppError)
  })

  it('refuses a call that omits reason', async () => {
    const w = await world()
    const beforeAudits = audits(w).length
    const beforeSnaps = snapshots(w).length
    const without = { files: [{ filename: 'photo.png', data_base64: (await png(4)).toString('base64'), alt: ALT }] }
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'upload_media', without))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'upload_media', without))
    expect(gui.code).toBe('validation_failed')
    expect(gui.status).toBe(400)
    expect(gui.message).toMatch(/^The input to upload_media is not valid: reason: /)
    expect(gui.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(mcp.code).toBe(gui.code)
    expect(mcp.message).toBe(gui.message)
    expect(liveNamed(w, 'photo.png')).toHaveLength(0)
    expect(audits(w)).toHaveLength(beforeAudits)
    expect(snapshots(w)).toHaveLength(beforeSnaps)
  })

  it('refuses a role without media.upload before it reads the file', async () => {
    const w = await world()
    const none = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const bad = { files: [{ filename: 'x.png', data_base64: 'not base64!!' }], reason: REASON }
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(none), 'upload_media', bad))
    expect(refused.code).toBe('forbidden')
    expect(refused.message).toBe(REFUSAL)
    const token = await failure(() => invoke(w.ctx, agentPrincipal({ ...w.agent, actor: { ...w.agent.actor, role: 'none', isOperator: false } }, 'mcp'), 'upload_media', bad))
    expect(token.code).toBe('forbidden')
    expect(token.message).toBe(refused.message)
    const looked = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'upload_media', bad))
    expect(looked.code).toBe('validation_failed')
    expect(liveNamed(w, 'x.png')).toHaveLength(0)
    expect(audits(w)).toHaveLength(0)
    expect(snapshots(w)).toHaveLength(0)
  })

  it('records a snapshot a GUI undo bins the created rows', async () => {
    const w = await world()
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'upload_media', await body(60))) as Saved
    expect(liveNamed(w, 'photo.png')).toHaveLength(1)
    const snap = snapshots(w).at(-1)!
    expect(snap.status).toBe('published')
    expect(snap.tokenId).toBeNull()
    expect((snap.snapshot as { op?: string }).op).toBe('upload_media')
    await invoke(w.ctx, guiPrincipal(w.editor), 'undo_change', { change_id: snap.id, reason: 'Put the photo back.' })
    expect(liveNamed(w, 'photo.png')).toHaveLength(0)
    expect(rowsNamed(w, 'photo.png')[0]?.id).toBe(saved.results[0]!.media.media_id)
    expect(rowsNamed(w, 'photo.png')[0]?.deletedAt).toBeTruthy()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, snap.id)).get()!.status).toBe('undone')
  }, 30_000)

  it('undo bins the created rows', async () => {
    const w = await world()
    const inputBody = await body(70)
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'upload_media', inputBody)) as Saved
    expect(liveNamed(w, 'photo.png')).toHaveLength(1)
    const principal = guiPrincipal(w.editor)
    const input = uploadMedia.input.parse(inputBody)
    authorise(principal, uploadMedia, input)
    await uploadMedia.undo(w.ctx, principal, input)
    expect(liveNamed(w, 'photo.png')).toHaveLength(0)
    expect(rowsNamed(w, 'photo.png').find((row) => row.id === saved.results[0]!.media.media_id)?.deletedAt).toBeTruthy()
    expect(snapshots(w).at(-1)?.status).toBe('undone')
  }, 30_000)

  it('a second upload of the same bytes is not binned', async () => {
    async function twice(via: 'gui' | 'mcp') {
      const w = await world()
      const bytes = (await png(via === 'gui' ? 80 : 90)).toString('base64')
      const principal = via === 'gui' ? guiPrincipal(w.editor) : agentPrincipal(w.agent, via)
      const firstBody = { files: [{ filename: 'first.png', data_base64: bytes, alt: ALT }], reason: REASON }
      const secondBody = { files: [{ filename: 'second.png', data_base64: bytes }], reason: REASON }
      const first = (await invoke(w.ctx, principal, 'upload_media', firstBody)) as Saved
      const second = (await invoke(w.ctx, principal, 'upload_media', secondBody)) as Saved
      const input = uploadMedia.input.parse(secondBody)
      authorise(principal, uploadMedia, input)
      await uploadMedia.undo(w.ctx, principal, input)
      return {
        firstId: first.results[0]!.media.media_id,
        duplicate: second.results[0]!.duplicate,
        same: second.results[0]!.media.media_id,
        alt: second.results[0]!.media.alt,
        live: liveNamed(w, 'first.png').map((row) => row.id),
      }
    }
    const gui = await twice('gui')
    const mcp = await twice('mcp')
    expect(gui.duplicate).toBe(true)
    expect(gui.same).toBe(gui.firstId)
    expect(gui.alt).toBe(ALT)
    expect(gui.live).toEqual([gui.firstId])
    expect(mcp.duplicate).toBe(true)
    expect(mcp.same).toBe(mcp.firstId)
    expect(mcp.alt).toBe(ALT)
    expect(mcp.live).toEqual([mcp.firstId])
    expect(mcp.firstId).not.toBe(gui.firstId)
  }, 30_000)

  it('advertises the operation schema on MCP and REST', async () => {
    const listed = OPERATION_BY_NAME.get('upload_media')!
    expect(listed.input).toBe(uploadMedia.input)
    expect(listed.guiInput).toBeUndefined()
    const schema = inputJsonSchema(listed)
    expect(loadTools({ names: ['upload_media'] }).tools[0]?.inputSchema).toEqual(schema)
    const w = await world()
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'upload_media' }) as { inputSchema: unknown }
    expect(described.inputSchema).toEqual(schema)
    const spec = buildOpenApi() as { paths: Record<string, Record<string, unknown>> }
    const post = spec.paths['/media/uploads']?.post as Record<string, unknown>
    const requestBody = post.requestBody as { content: Record<string, { schema: { properties?: Record<string, unknown>; required?: string[] } }> }
    const bodySchema = requestBody.content['application/json']!.schema
    expect(bodySchema.properties).toEqual(schema.properties)
    expect(bodySchema.required).toEqual(schema.required)
    expect(schema.required).toEqual(expect.arrayContaining(['files', 'reason']))
  })
})
