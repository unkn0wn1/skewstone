// Crop and alt suggestions are media.upload, the same can() for a token and a session (ADR 0005).
// Every membership role may upload. The denial is a principal with role none (no content role, not an operator).
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { changes, media, mediaCrops, sites } from '../server/db/schema'
import { assistantText, mockProvider } from '../server/services/ai-provider'
import { operationRight } from '../server/services/agent/discovery'
import { guiPrincipal, invoke, OPERATION_BY_NAME } from '../server/services/agent/operations'
import { uploadMedia } from '../server/services/media'
import { mediaDir } from '../server/utils/state'
import { readSettings } from '../shared/settings'
import { addToken, code, world, type World, callOperation } from './agent-helpers'

const REASON = 'The owner asked for this crop.'

const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

function enableAi(w: World) {
  const current = w.ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, w.ctx.siteId)).get()!
  const settings = readSettings(current.settings)
  w.ctx.db.update(sites).set({ settings: { ...settings, ai: { ...settings.ai, enabled: true, smallModel: 'grok-small' } } }).where(eq(sites.id, w.ctx.siteId)).run()
}

async function jpeg(width = 640, height = 480) {
  return sharp({ create: { width, height, channels: 3, background: { r: 40, g: 120, b: 80 } } }).jpeg().toBuffer()
}

async function photo(w: World, filename: string, width = 640, height = 480) {
  const up = await uploadMedia(w.ctx, w.editor, { filename, data: await jpeg(width, height), mediaDir: mediaDir(w.ctx) })
  return up.media.id
}

const cropInput = (mediaId: string) => ({
  media_id: mediaId,
  ratio: '4:3',
  rect: { x: 0, y: 0, width: 640, height: 480 },
  reason: REASON,
})

function cropsFor(w: World, mediaId: string) {
  return w.ctx.db.select().from(mediaCrops).where(eq(mediaCrops.mediaId, mediaId)).all()
}

describe('media crop and alt suggestions use media.upload for a token and a session', () => {
  it('lists them under media.upload, not page.edit', () => {
    for (const name of ['approve_media_crop', 'suggest_media_alt', 'suggest_media_alt_batch'] as const) {
      expect(operationRight(OPERATION_BY_NAME.get(name)!), name).toBe('media.upload')
      expect(OPERATION_BY_NAME.get(name)!.action, name).toBeUndefined()
    }
  })

  it('a publisher token stores a crop and undo removes it; a session does the same; an edit_sections deny does not block it', async () => {
    const w = await world([{ label: 'No section edits', actions: ['edit_sections'], result: 'deny' }])
    const id = await photo(w, 'field.jpg')
    const publisher = addToken(w, { name: 'Publisher media', access: 'draft', ownerUserId: w.publisher.id })

    const saved = call(w, 'approve_media_crop', cropInput(id), publisher.agent)
    expect(saved.cropId).toMatch(/^crp_/)
    expect(cropsFor(w, id)).toHaveLength(1)

    const row = w.ctx.db.select().from(changes).all().filter((c) => c.kind === 'snapshot' && (c.snapshot as { op?: string }).op === 'approve_media_crop').at(-1)!
    await call(w, 'undo_change', { change_id: row.id, reason: 'Put the full photo back.' }, publisher.agent)
    expect(cropsFor(w, id)).toHaveLength(0)

    const viaGui = invoke(w.ctx, guiPrincipal(w.publisher), 'approve_media_crop', {
      media_id: id,
      ratio: '4:3',
      rect: { x: 0, y: 0, width: 640, height: 480 },
      reason: REASON,
    }) as { cropId: string }
    expect(viaGui.cropId).toMatch(/^crp_/)
    expect(cropsFor(w, id)).toHaveLength(1)

    const again = await photo(w, 'other.jpg')
    const byAdmin = call(w, 'approve_media_crop', cropInput(again))
    expect(byAdmin.cropId).toMatch(/^crp_/)
    expect(cropsFor(w, again)).toHaveLength(1)
  })

  it('denies a role-none token exactly as a role-none session is denied', async () => {
    const w = await world()
    // Memberships cannot store role none (CHECK). A person with no content role has no membership, so they
    // cannot sign in. The can() gate still sees the actor both surfaces pass in. Same id, same role, same denial.
    const publisher = addToken(w, { name: 'Publisher media', access: 'draft', ownerUserId: w.publisher.id })
    const noneAgent = { ...publisher.agent, actor: { ...publisher.agent.actor, role: 'none' as const, isOperator: false } }
    const session = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    // A real photo, so a refusal is the role and not a missing file.
    const id = await photo(w, 'field.jpg')
    const input = cropInput(id)
    expect(await code(() => call(w, 'approve_media_crop', input, noneAgent))).toBe('forbidden')
    expect(await code(() => invoke(w.ctx, guiPrincipal(session), 'approve_media_crop', { media_id: id, ratio: '4:3', rect: input.rect, reason: REASON }))).toBe('forbidden')
    expect(await code(() => call(w, 'suggest_media_alt', { media_id: id, reason: REASON }, noneAgent))).toBe('forbidden')
    expect(await code(() => invoke(w.ctx, guiPrincipal(session), 'suggest_media_alt', { media_id: id, reason: REASON }))).toBe('forbidden')
    expect(await code(() => call(w, 'suggest_media_alt_batch', { reason: REASON }, noneAgent))).toBe('forbidden')
    expect(await code(() => invoke(w.ctx, guiPrincipal(session), 'suggest_media_alt_batch', { reason: REASON }))).toBe('forbidden')
    expect(w.ctx.db.select().from(mediaCrops).all()).toHaveLength(0)
  })

  it('a publisher token gets a suggestion and does not save it; the builder sends a reason', async () => {
    const w = await world()
    enableAi(w)
    const id = await photo(w, 'field.jpg')
    const other = await photo(w, 'other.jpg', 641, 480)
    w.ctx.aiProvider = mockProvider([
      assistantText('A green field under a clear sky.'),
      assistantText('A green field.'),
      assistantText('A darker green field.'),
      assistantText('The same field from farther away.'),
    ])
    const publisher = addToken(w, { name: 'Publisher media', access: 'draft', ownerUserId: w.publisher.id })

    const one = await call(w, 'suggest_media_alt', { media_id: id, reason: REASON }, publisher.agent)
    expect(one).toMatchObject({ mediaId: id, suggestion: 'A green field under a clear sky.' })
    expect(w.ctx.db.select().from(media).where(eq(media.id, id)).get()?.alt).toBeNull()

    const viaGui = await invoke(w.ctx, guiPrincipal(w.publisher), 'suggest_media_alt', { media_id: id, reason: REASON })
    expect(viaGui).toMatchObject({ mediaId: id, suggestion: 'A green field.' })

    const batch = await call(w, 'suggest_media_alt_batch', { ids: [id, other], reason: REASON }, publisher.agent)
    expect(batch.items).toHaveLength(2)
    expect(batch.items.every((item: { suggestion: string | null }) => item.suggestion)).toBe(true)
    expect(w.ctx.db.select().from(media).where(eq(media.id, other)).get()?.alt).toBeNull()
  })
})
