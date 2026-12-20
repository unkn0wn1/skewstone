import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkPluginFiles } from '../shared/plugins/check'
import { checkEndpointReply, parseEndpointAddress } from '../shared/plugins/endpoint'
import { parseManifest } from '../shared/plugins/manifest'
import { writeTarGz } from '../shared/plugins/archive'
import { pluginSettings, sites } from '../server/db/schema'
import { AppError } from '../server/services/errors'
import { guiPrincipal, invoke, OPERATION_BY_NAME } from '../server/services/agent/operations'
import { installPluginArchive } from '../server/services/plugins/install'
import { listPlugins, savePluginSettings } from '../server/services/plugins/lifecycle'
import { clearPluginRuntimes } from '../server/services/plugins/runtime'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { setBlockRegistry } from '../server/utils/state'
import { testPluginEndpoint } from '../app/composables/plugin-endpoint-test'
import { setup } from './helpers'
import type { ActingAs } from '../server/services/context'
import { endpointCoreRange, fixtureCoreRange } from './plugin-core-range'

afterEach(() => {
  setBlockRegistry(createDefaultRegistry())
  clearPluginRuntimes()
  vi.restoreAllMocks()
})

const html = '<section class="total">{{heading}}</section>'

function contract(over: Record<string, unknown> = {}) {
  return {
    id: 'live-total',
    name: 'Live total',
    version: '1.0.0',
    sitebuilder: endpointCoreRange,
    permissions: ['blocks', 'settings'],
    csp: { img: [], frame: [], script: [], connect: [] as string[], font: [] },
    endpoints: [{
      name: 'total',
      method: 'GET',
      params: [],
      response: { type: 'object', fields: { raised: { type: 'number', required: true } } },
      example: { raised: 1200 },
    }],
    settings: { type: 'object', fields: { totalUrl: { type: 'endpoint', endpoint: 'total' } } },
    blocks: [{
      type: 'Total', v: 1, label: 'Total', category: 'Text',
      props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
      template: 'total.html',
      example: { heading: 'Raised' },
    }],
    ...over,
  }
}

function filesOf(doc: unknown, source = html) {
  return { 'plugin.json': JSON.stringify(doc), 'total.html': source }
}

function pack(doc: unknown) {
  return writeTarGz([
    { path: 'plugin.json', bytes: Buffer.from(JSON.stringify(doc)) },
    { path: 'total.html', bytes: Buffer.from(html) },
  ])
}

async function rejected(run: () => unknown): Promise<AppError> {
  try {
    await run()
  } catch (error) {
    if (error instanceof AppError) return error
    throw error
  }
  throw new Error('expected an AppError')
}

const owner = (actor: ActingAs): ActingAs => ({ ...actor, isOperator: true })

describe('plugin backend contracts', () => {
  it('parses a contract, refuses one that still includes 0.3.1, and leaves a package without one alone', () => {
    const good = checkPluginFiles(filesOf(contract()))
    expect(good.ok).toBe(true)
    if (good.ok) expect(good.manifest.endpoints?.[0]).toMatchObject({ name: 'total', method: 'GET', example: { raised: 1200 } })
    const old = checkPluginFiles(filesOf(contract({ sitebuilder: fixtureCoreRange })))
    expect(old.ok).toBe(false)
    if (!old.ok) expect(old.issues.map((issue) => issue.message).join(' ')).toContain('0.4.0')
    const badExample = contract()
    ;(badExample.endpoints[0] as { example: unknown }).example = { raised: 'nope' }
    const mismatched = checkPluginFiles(filesOf(badExample))
    expect(mismatched.ok).toBe(false)
    const plain = parseManifest({
      id: 'hello-note', name: 'Hello', version: '1.0.0', sitebuilder: fixtureCoreRange, permissions: ['blocks'],
      csp: { img: [], frame: [], script: [], connect: [], font: [] },
      blocks: [{ type: 'Note', v: 1, label: 'Note', category: 'Text', props: { type: 'object', fields: { heading: { type: 'string', max: 40, required: true } } }, template: 'note.html', example: { heading: 'Hi' } }],
    }, new Map([['note.html', Buffer.from('<p>{{heading}}</p>')]]))
    expect(plain.ok).toBe(true)
    if (plain.ok) expect(plain.value.manifest.endpoints).toBeUndefined()
  })

  it('refuses a template that prints the address or puts it in href', () => {
    const printed = checkPluginFiles(filesOf(contract(), '<p>{{totalUrl}}</p>'))
    expect(printed.ok).toBe(false)
    const linked = checkPluginFiles(filesOf(contract(), '<a href="{{totalUrl}}">Go</a>'))
    expect(linked.ok).toBe(false)
    if (!linked.ok) expect(linked.issues.some((issue) => issue.path === 'total.html')).toBe(true)
  })

  it('refuses http, an IP, a query, a user, a hash and a wildcard', () => {
    for (const value of ['http://proxy.example/total', 'https://127.0.0.1/total', 'https://[::1]/total', 'https://proxy.example/total?k=1', 'https://user:pass@proxy.example/total', 'https://proxy.example/total#x', 'https://*.example/total']) {
      expect(parseEndpointAddress(value).ok, value).toBe(false)
    }
    expect(parseEndpointAddress('/raised').ok).toBe(true)
    expect(parseEndpointAddress('https://proxy.example/total').ok).toBe(true)
  })

  it('saves a site path and the site origin with no confirm, and holds a new https origin', async () => {
    const s = setup()
    s.ctx.db.update(sites).set({ primaryDomain: 'example.org' }).where(eq(sites.id, s.ctx.siteId)).run()
    const row = await installPluginArchive(s.ctx, s.admin2, pack(contract()), null)
    if (row.status !== 'enabled') throw new Error(row.status)
    await savePluginSettings(s.ctx, s.editor, row.id, { totalUrl: '/raised' })
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).get()?.doc).toEqual({ totalUrl: '/raised' })
    await savePluginSettings(s.ctx, s.editor, row.id, { totalUrl: 'https://example.org/total' })
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).get()?.doc).toEqual({ totalUrl: 'https://example.org/total' })
    const held = await savePluginSettings(s.ctx, s.editor, row.id, { totalUrl: 'https://proxy.example/total' })
    expect(held).toEqual({ status: 'needs_origin_confirm', pluginId: 'live-total', origins: ['https://proxy.example'] })
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).get()?.doc).toEqual({ totalUrl: 'https://example.org/total' })
    await savePluginSettings(s.ctx, s.editor, row.id, { totalUrl: 'https://proxy.example/total' }, true)
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).get()?.doc).toEqual({ totalUrl: 'https://proxy.example/total' })
    await savePluginSettings(s.ctx, s.editor, row.id, { totalUrl: 'https://proxy.example/other' })
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).get()?.doc).toEqual({ totalUrl: 'https://proxy.example/other' })
    const listed = listPlugins(s.ctx, s.editor)
    expect(listed.plugins[0]?.endpoints[0]).toMatchObject({ name: 'total', method: 'GET' })
    expect(listed.plugins[0]?.settings.find((field) => field.key === 'totalUrl')).toMatchObject({ type: 'endpoint', endpoint: 'total', value: 'https://proxy.example/other' })
  })

  it('refuses a new origin when an owner must approve, and an owner can save it', async () => {
    const s = setup()
    s.ctx.db.update(sites).set({ settings: { choices: { plugins: { adminConfirmsOrigins: false } } } }).where(eq(sites.id, s.ctx.siteId)).run()
    const row = await installPluginArchive(s.ctx, s.admin2, pack(contract()), null)
    if (row.status !== 'enabled') throw new Error(row.status)
    const denied = await rejected(() => savePluginSettings(s.ctx, s.editor, row.id, { totalUrl: 'https://proxy.example/total' }, true))
    expect(denied.code).toBe('forbidden')
    expect(denied.message).toBe('An owner has to save this address.')
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).all()).toHaveLength(0)
    await savePluginSettings(s.ctx, owner(s.admin), row.id, { totalUrl: 'https://proxy.example/total' })
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).get()?.doc).toEqual({ totalUrl: 'https://proxy.example/total' })
  })

  it('keeps the address when the package is upgraded', async () => {
    const s = setup()
    const row = await installPluginArchive(s.ctx, s.admin2, pack(contract()), null)
    if (row.status !== 'enabled') throw new Error(row.status)
    await savePluginSettings(s.ctx, s.editor, row.id, { totalUrl: 'https://proxy.example/total' }, true)
    const next = contract({ version: '1.0.1' })
    const upgraded = await installPluginArchive(s.ctx, s.admin2, pack(next), null)
    expect(upgraded.status).toBe('enabled')
    expect(s.ctx.db.select().from(pluginSettings).where(eq(pluginSettings.pluginId, 'live-total')).get()?.doc).toEqual({ totalUrl: 'https://proxy.example/total' })
  })

  it('checks a reply the caller fetched and does not fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('the builder must not fetch'))
    const s = setup()
    const row = await installPluginArchive(s.ctx, s.admin2, pack(contract()), null)
    if (row.status !== 'enabled') throw new Error(row.status)
    const endpoint = listPlugins(s.ctx, s.editor).plugins[0]?.endpoints[0]
    if (!endpoint) throw new Error('missing contract')
    expect(checkEndpointReply(endpoint, { raised: 1 })).toEqual({ ok: true })
    expect(checkEndpointReply(endpoint, { raised: 1, extra: true }).ok).toBe(false)
    const checked = invoke(s.ctx, guiPrincipal(s.editor), 'check_plugin_endpoint', { plugin_id: 'live-total', name: 'total', body: { raised: 4 } })
    expect(checked).toEqual({ ok: true })
    const tool = OPERATION_BY_NAME.get('check_plugin_endpoint')
    expect(tool?.level).toBe('read')
    expect(tool?.input.safeParse({ plugin_id: 'live-total', name: 'total', body: { raised: 1 }, url: 'https://proxy.example/total' }).success).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(row.id).toBeTruthy()
  })
})

describe('test connection in the browser', () => {
  const endpoint = {
    name: 'total',
    method: 'GET' as const,
    params: [],
    response: { type: 'object' as const, fields: { raised: { type: 'number', required: true } } },
    example: { raised: 1 },
  }

  it('omits credentials, does not follow a redirect, and checks the body', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ raised: 5 }), { status: 200 }))
    const message = await testPluginEndpoint({ address: 'https://proxy.example/total', endpoint, primaryDomain: 'example.org' })
    expect(message).toBe('The reply matches the contract.')
    expect(fetchSpy).toHaveBeenCalledWith('https://proxy.example/total', { method: 'GET', credentials: 'omit', redirect: 'manual', cache: 'no-store' })
    fetchSpy.mockResolvedValue({ type: 'opaqueredirect', status: 0, text: async () => '' } as Response)
    expect(await testPluginEndpoint({ address: 'https://proxy.example/total', endpoint, primaryDomain: null })).toContain('redirected')
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await testPluginEndpoint({ address: '/raised', endpoint, primaryDomain: 'example.org' })).toContain('visitor on this site')
    expect(await testPluginEndpoint({ address: '/raised', endpoint, primaryDomain: null })).toContain('no public address')
  })
})
