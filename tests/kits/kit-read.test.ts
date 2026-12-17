// list_site_kits stays small. get_site_kit payloads are accepted by the real write ops.
// The read never inserts a media row.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { changes, media } from '../../server/db/schema'
import { handleRpc, type RpcRequest } from '../../server/services/agent/mcp'
import { guiPrincipal, invoke } from '../../server/services/agent/operations'
import { MAX_PAGES_IN_BUILD } from '../../server/services/agent/schemas'
import { authenticateAgent, createAgentToken } from '../../server/services/agent/tokens'
import { runJobsOnce } from '../../server/services/jobs'
import { installPluginArchive } from '../../server/services/plugins/install'
import { applyPluginRegistry } from '../../server/services/plugins/load'
import { createPublishHandler } from '../../server/services/publish'
import { createSitePart } from '../../server/services/site-parts'
import type { ActingAs, ServiceCtx } from '../../server/services/context'
import { AppError } from '../../server/services/errors'
import { SITE_KITS } from '../../shared/kits'
import { expandKitPages } from '../../shared/kits/expand'
import { GET_SITE_KIT_MAX_BYTES, KIT_PAGE_BATCH, LIST_SITE_KITS_MAX_BYTES } from '../../shared/kits/payload'
import { packSource } from '../../shared/plugins/repo'
import { callOperation, code } from '../agent-helpers'
import { setup } from '../helpers'

const REASON = 'The owner asked to apply this kit.'
const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

interface Upload {
  key: string
  filename: string
  alt: string
  credit: string
  bytes: number
  focal: { x: number; y: number } | null
}
interface Look {
  ready: boolean
  unresolved: { media: string[]; embeds: string[] }
  uploads: Upload[]
  edit_brand: { set: Record<string, unknown>; unset?: string[] }
  set_header: Record<string, unknown>
  set_footer: Record<string, unknown>
  component_styles: { type: string; defaults: Record<string, unknown> }[]
}
interface Pages {
  ready: boolean
  plugins: 'official' | null
  page_types: { key: string; extra_blocks: string[] }[]
  unresolved: { media: string[]; embeds: string[] }
  uploads: Upload[]
  embeds: { key: string; provider: string; name: string; config: Record<string, string> }[]
  choices: { key: string; title: string; path: string }[]
  pages: { pages: Record<string, unknown>[] }[]
}

async function installOfficial(ctx: ServiceCtx, actor: ActingAs) {
  const repoDir = process.env.SITEBUILDER_PLUGIN_REPO_DIR
  if (repoDir) {
    const index = JSON.parse(readFileSync(join(repoDir, 'index.json'), 'utf8')) as { plugins: { id: string; archive: string; signature: string }[] }
    for (const entry of index.plugins) {
      const result = await installPluginArchive(ctx, actor, readFileSync(join(repoDir, entry.archive)), readFileSync(join(repoDir, entry.signature)))
      if (result.status !== 'enabled') throw new Error(`Plugin ${entry.id} installed as ${result.status}.`)
    }
  } else {
    const official = join(process.cwd(), 'plugins/official')
    if (!existsSync(official)) throw new Error('No official plugin sources found.')
    for (const name of readdirSync(official).filter((entry) => statSync(join(official, entry)).isDirectory()).sort()) {
      const packed = packSource(join(official, name))
      const result = await installPluginArchive(ctx, actor, packed.archive, null)
      if (result.status !== 'enabled') throw new Error(`Plugin ${name} installed as ${result.status}.`)
    }
  }
  ctx.registry = await applyPluginRegistry(ctx)
}

async function drainPublishes(ctx: ServiceCtx) {
  const handlers = { publish: createPublishHandler() }
  for (let i = 0; i < 40; i++) {
    if ((await runJobsOnce(ctx, handlers, ['publish'])) === 0) return
  }
  throw new Error('Publish jobs did not finish.')
}

async function importAll(ctx: ServiceCtx, agent: ReturnType<typeof authenticateAgent>, kitKey: string, uploads: Upload[]) {
  const ids: Record<string, string> = {}
  for (let i = 0; i < uploads.length; i += 20) {
    const slice = uploads.slice(i, i + 20)
    const result = (await callOperation(ctx, agent, 'import_kit_media', { key: kitKey, media: slice.map((file) => file.key), reason: REASON })) as { media_ids: Record<string, string> }
    Object.assign(ids, result.media_ids)
  }
  return ids
}

describe('kit read ops', () => {
  it('keeps the list under the byte budget, and a read does not write', async () => {
    expect(KIT_PAGE_BATCH).toBe(MAX_PAGES_IN_BUILD)
    const s = setup()
    const made = createAgentToken(s.ctx, s.publisher, { name: 'Kit reader', access: 'draft', rules: [] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    const before = s.ctx.db.select({ id: media.id }).from(media).where(eq(media.siteId, s.ctx.siteId)).all().length
    const listed = (await callOperation(s.ctx, agent, 'list_site_kits', {})) as { kits: { key: string }[] }
    const bytes = Buffer.byteLength(JSON.stringify(listed))
    expect(bytes).toBeLessThanOrEqual(LIST_SITE_KITS_MAX_BYTES)
    expect(bytes).toBeGreaterThan(200)
    expect(JSON.stringify(listed)).not.toContain('data_base64')
    expect(listed.kits.map((kit) => kit.key)).toEqual(Object.values(SITE_KITS).map((kit) => kit.key))
    for (const kitKey of Object.values(SITE_KITS).map((kit) => kit.key)) {
      for (const part of ['look', 'pages'] as const) {
        const body = await callOperation(s.ctx, agent, 'get_site_kit', { key: kitKey, part })
        const json = JSON.stringify(body)
        expect(Buffer.byteLength(json), `${kitKey} ${part}`).toBeLessThanOrEqual(GET_SITE_KIT_MAX_BYTES)
        expect(json).not.toContain('data_base64')
      }
    }
    const look = (await callOperation(s.ctx, agent, 'get_site_kit', { key: 'riverside', part: 'look' })) as Look
    expect(look.ready).toBe(false)
    expect(look.unresolved.media).toContain('logo')
    expect(look.uploads.every((file) => file.bytes > 0 && !('data_base64' in file))).toBe(true)
    const logo = look.uploads.find((file) => file.key === 'logo')
    expect(logo?.filename).toBeTruthy()
    expect(logo?.alt).toBeTruthy()
    expect(logo?.credit).toBeTruthy()
    expect(s.ctx.db.select({ id: media.id }).from(media).where(eq(media.siteId, s.ctx.siteId)).all().length).toBe(before)
    expect(await code(() => callOperation(s.ctx, agent, 'get_site_kit', { key: 'missing', part: 'look' }))).toBe('not_found')
    let missingPart: unknown
    try {
      callOperation(s.ctx, agent, 'get_site_kit', { key: 'riverside' })
    } catch (error) {
      missingPart = error
    }
    expect(missingPart).toBeInstanceOf(AppError)
    expect((missingPart as AppError).code).toBe('validation_failed')
    expect((missingPart as AppError).message).toBe('The input to get_site_kit is not valid: part: part is required and must be "look" or "pages".')

    expect(await code(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_site_kits', {}))).toBe('ok')
    expect(await code(() => invoke(s.ctx, guiPrincipal(s.publisher), 'get_site_kit', { key: 'lumenvale', part: 'look' }))).toBe('ok')
    const mcp = (await handleRpc(s.ctx, agent, rpc('tools/call', { name: 'list_site_kits', arguments: {} }))) as { result: { isError: boolean } }
    expect(mcp.result.isError).toBe(false)
  }, 60_000)

  it('imports a kit picture once, and undo bins that file', async () => {
    const s = setup()
    const made = createAgentToken(s.ctx, s.admin, { name: 'Kit importer', access: 'draft', rules: [] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    const first = (await callOperation(s.ctx, agent, 'import_kit_media', { key: 'riverside', media: ['logo'], reason: REASON })) as { media_ids: Record<string, string>; created_ids: string[] }
    expect(first.created_ids).toHaveLength(1)
    expect(first.media_ids['@logo']).toBe(first.created_ids[0])
    const change = s.ctx.db.select().from(changes).where(eq(changes.title, 'import_kit_media')).get()
    expect(change?.status).toBe('published')
    await callOperation(s.ctx, agent, 'undo_change', { change_id: change!.id, reason: REASON })
    const binned = s.ctx.db.select().from(media).where(eq(media.id, first.created_ids[0]!)).get()
    expect(binned?.deletedAt).toBeTruthy()
    const second = (await callOperation(s.ctx, agent, 'import_kit_media', { key: 'riverside', media: ['logo'], reason: REASON })) as { media_ids: Record<string, string>; created_ids: string[] }
    expect(second.created_ids).toHaveLength(1)
    expect(second.media_ids['@logo']).not.toBe(first.media_ids['@logo'])
  })

  it.each(Object.values(SITE_KITS).map((kit) => kit.key))('round-trips %s through the write ops', async (key) => {
    const s = setup()
    const made = createAgentToken(s.ctx, s.admin, { name: 'Kit writer', access: 'draft', rules: [] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    createSitePart(s.ctx, 'header', 'header', 'Header', s.admin)
    createSitePart(s.ctx, 'footer', 'footer', 'Footer', s.admin)
    createSitePart(s.ctx, 'menu', 'main', 'Main menu', s.admin)

    const first = (await callOperation(s.ctx, agent, 'get_site_kit', { key, part: 'look' })) as Look
    expect(first.uploads.length).toBeGreaterThan(0)
    expect(JSON.stringify(first)).not.toContain('data_base64')
    const mediaIds = await importAll(s.ctx, agent, key, first.uploads)
    const again = (await callOperation(s.ctx, agent, 'import_kit_media', { key, media: first.uploads.map((file) => file.key), reason: REASON })) as { media_ids: Record<string, string>; created_ids: string[] }
    expect(again.media_ids).toEqual(mediaIds)
    expect(again.created_ids).toEqual([])
    const logoRow = s.ctx.db.select().from(media).where(eq(media.id, mediaIds['@logo'] ?? '')).get()
    expect(logoRow?.kitSource).toBe(`kit:${key}:logo`)
    expect(logoRow?.alt).toBe(first.uploads.find((file) => file.key === 'logo')?.alt)
    const look = (await callOperation(s.ctx, agent, 'get_site_kit', { key, part: 'look', media_ids: mediaIds })) as Look
    expect(look.ready).toBe(true)
    expect(look.unresolved.media).toEqual([])
    await callOperation(s.ctx, agent, 'edit_brand', { ...look.edit_brand, reason: REASON })
    const brand = (await callOperation(s.ctx, agent, 'get_brand', {})) as { doc: { tokens: { accent: string }; logoMediaId?: string } }
    expect(brand.doc.tokens.accent).toBe(SITE_KITS[key as keyof typeof SITE_KITS].look.brand.tokens.accent)
    expect(brand.doc.logoMediaId).toMatch(/^med_/)
    await callOperation(s.ctx, agent, 'set_header', { ...look.set_header, reason: REASON })
    await callOperation(s.ctx, agent, 'set_footer', { ...look.set_footer, reason: REASON })
    for (const style of look.component_styles) {
      await callOperation(s.ctx, agent, 'set_component_style', { type: style.type, defaults: style.defaults, reason: REASON })
    }

    const draft = (await callOperation(s.ctx, agent, 'get_site_kit', { key, part: 'pages' })) as Pages
    expect(draft.choices.length).toBe(expandKitPages(SITE_KITS[key as keyof typeof SITE_KITS], s.clock.now()).length)
    if (draft.plugins === 'official') {
      await installOfficial(s.ctx, s.admin)
      await drainPublishes(s.ctx)
      for (const type of draft.page_types) {
        const current = (await callOperation(s.ctx, agent, 'get_page_type', { key: type.key })) as { doc: { allowedBlocks: string[] } }
        const allowedBlocks = [...new Set([...current.doc.allowedBlocks, ...type.extra_blocks])]
        await callOperation(s.ctx, agent, 'update_page_type', { key: type.key, set: { allowedBlocks }, reason: REASON })
        await callOperation(s.ctx, agent, 'publish_page_type', { key: type.key, reason: REASON })
      }
      await drainPublishes(s.ctx)
    }
    const pageMedia = await importAll(s.ctx, agent, key, draft.uploads)
    const framed = draft.uploads.find((file) => file.focal)
    if (framed) {
      const row = s.ctx.db.select().from(media).where(eq(media.id, pageMedia[`@${framed.key}`] ?? '')).get()
      expect(row?.alt).toBe(framed.alt)
      expect(row?.focalX).toBeGreaterThan(0)
      expect(row?.kitSource).toBe(`kit:${key}:${framed.key}`)
    }
    const embedIds: Record<string, string> = {}
    for (const embed of draft.embeds) {
      const madeEmbed = (await callOperation(s.ctx, agent, 'create_embed', { provider: embed.provider, name: embed.name, config: embed.config, reason: REASON })) as { id: string }
      embedIds[embed.key] = madeEmbed.id
    }
    const ready = (await callOperation(s.ctx, agent, 'get_site_kit', { key, part: 'pages', media_ids: { ...mediaIds, ...pageMedia }, embed_ids: embedIds })) as Pages
    expect(ready.ready).toBe(true)
    let created = 0
    for (const batch of ready.pages) {
      expect(batch.pages.length).toBeGreaterThan(0)
      expect(batch.pages.length).toBeLessThanOrEqual(KIT_PAGE_BATCH)
      const out = (await callOperation(s.ctx, agent, 'create_pages', { pages: batch.pages, reason: REASON })) as { result: { pages_created: unknown[] } }
      expect(out.result.pages_created).toHaveLength(batch.pages.length)
      created += batch.pages.length
    }
    expect(created).toBe(draft.choices.length)
  }, 180_000)
})
