// suggest_media_alt and suggest_media_alt_batch are reads: a read-only token may call them, and they store no site content.
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { agentCalls, aiSessions, media, sites } from '../../server/db/schema'
import { assistantText, mockProvider } from '../../server/services/ai-provider'
import { agentPrincipal, guiPrincipal, invoke, OPERATION_BY_NAME } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { AppError } from '../../server/services/errors'
import { uploadMedia } from '../../server/services/media'
import { mediaDir } from '../../server/utils/state'
import { readSettings } from '../../shared/settings'
import { addToken, world, type World } from '../agent-helpers'
import { siteContentFingerprint } from './site-content'

const REASON = 'The photo has no alt text.'
const READ_ONLY = 'This token is read-only. Ask the site owner for a token that can make drafts.'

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

function reader(w: World) {
  return addToken(w, { name: 'Reader', access: 'read', ownerUserId: w.publisher.id })
}

function callsFor(w: World, tokenId: string) {
  return w.ctx.db.select().from(agentCalls).where(eq(agentCalls.tokenId, tokenId)).all().map((row) => row.kind)
}

describe('suggest alt text is a read', () => {
  it('lets a read-only token have a suggestion, counts a read, and leaves site content unchanged', async () => {
    const w = await world()
    enableAi(w)
    const id = await photo(w, 'field.jpg')
    w.ctx.aiProvider = mockProvider([assistantText('A green field under a clear sky.')])
    const ro = reader(w)
    const before = siteContentFingerprint(w.ctx)
    const suggestion = await invoke(w.ctx, agentPrincipal(ro.agent, 'rest'), 'suggest_media_alt', { media_id: id, reason: REASON })
    expect(suggestion).toMatchObject({ mediaId: id, suggestion: 'A green field under a clear sky.' })
    expect(w.ctx.db.select().from(media).where(eq(media.id, id)).get()?.alt).toBeNull()
    expect(siteContentFingerprint(w.ctx)).toEqual(before)
    expect(callsFor(w, ro.agent.token.id)).toEqual(['read'])
    const session = w.ctx.db.select().from(aiSessions).all().find((row) => row.taskType === 'alt_text' && row.targetId === id)
    expect(session?.tokensIn).toBeGreaterThan(0)
    expect(session?.costMicros).toBeGreaterThan(0)
  })

  it('lets the builder ask, records no change, and counts nothing', async () => {
    const w = await world()
    enableAi(w)
    const id = await photo(w, 'field.jpg')
    w.ctx.aiProvider = mockProvider([assistantText('A green field.')])
    const before = siteContentFingerprint(w.ctx)
    const callsBefore = w.ctx.db.select().from(agentCalls).all().length
    const suggestion = await invoke(w.ctx, guiPrincipal(w.publisher), 'suggest_media_alt', { media_id: id, reason: REASON })
    expect(suggestion).toMatchObject({ mediaId: id, suggestion: 'A green field.' })
    expect(siteContentFingerprint(w.ctx)).toEqual(before)
    expect(w.ctx.db.select().from(agentCalls).all()).toHaveLength(callsBefore)
    const session = w.ctx.db.select().from(aiSessions).all().find((row) => row.targetId === id)
    expect(session?.costMicros).toBeGreaterThan(0)
  })

  it('still refuses that read-only token on set_alt_text', async () => {
    const w = await world()
    const ro = reader(w)
    const id = await photo(w, 'field.jpg')
    try {
      invoke(w.ctx, agentPrincipal(ro.agent, 'rest'), 'set_alt_text', { media_id: id, alt: 'A field.', reason: REASON })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).message).toBe(READ_ONLY)
    }
    expect(callsFor(w, ro.agent.token.id)).toEqual([])
    expect(w.ctx.db.select().from(media).where(eq(media.id, id)).get()?.alt).toBeNull()
  })

  it('lets a read-only token suggest a batch and leaves site content unchanged', async () => {
    const w = await world()
    enableAi(w)
    const id = await photo(w, 'field.jpg')
    const other = await photo(w, 'other.jpg', 641, 480)
    w.ctx.aiProvider = mockProvider([assistantText('A green field.'), assistantText('A darker green field.')])
    const ro = reader(w)
    const before = siteContentFingerprint(w.ctx)
    const batch = (await invoke(w.ctx, agentPrincipal(ro.agent, 'rest'), 'suggest_media_alt_batch', { ids: [id, other], reason: REASON })) as {
      items: { suggestion: string | null }[]
    }
    expect(batch.items).toHaveLength(2)
    expect(batch.items.every((item) => item.suggestion)).toBe(true)
    expect(siteContentFingerprint(w.ctx)).toEqual(before)
    expect(callsFor(w, ro.agent.token.id)).toEqual(['read'])
    const sessions = w.ctx.db.select().from(aiSessions).all().filter((row) => row.taskType === 'alt_text')
    expect(sessions).toHaveLength(2)
    expect(sessions.every((row) => row.costMicros > 0)).toBe(true)
  })

  it('describes suggest_media_alt as a read with no undo', async () => {
    const listed = OPERATION_BY_NAME.get('suggest_media_alt')!
    expect(listed.level).toBe('read')
    expect(listed.undo).toBeUndefined()
    expect(OPERATION_BY_NAME.get('suggest_media_alt_batch')!.level).toBe('read')
    const tool = loadTools({ names: ['suggest_media_alt'] }).tools[0]!
    expect(tool.annotations.readOnlyHint).toBe(true)
    const w = await world()
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'describe_op', { name: 'suggest_media_alt' }) as {
      annotations: { readOnlyHint: boolean }
      level: string
    }
    expect(described.level).toBe('read')
    expect(described.annotations.readOnlyHint).toBe(true)
    expect(described).not.toHaveProperty('undo')
  })
})
