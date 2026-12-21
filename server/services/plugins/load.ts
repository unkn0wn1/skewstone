// Load enabled plugins into a site's block registry and runtimes (per site, ADR 0025 stage 4). A bad row is disabled, not fatal.
import { createHash } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { BlockDefinition } from '../../../shared/blocks/define'
import { createDefaultRegistry, type BlockRegistry } from '../../../shared/blocks/registry'
import { contentHash } from '../../../shared/plugins/hash'
import { blockDefinitions, parseManifest, type PluginManifest } from '../../../shared/plugins/manifest'
import { BUNDLE_ID } from '../../../shared/theme-css'
import type { Db } from '../../db/client'
import { pluginFiles, pluginSettings, plugins } from '../../db/schema'
import type { ServiceCtx } from '../context'
import { setBlockRegistry, tryDefaultRuntime } from '../../utils/state'
import { siteIdOfFile, type SiteRuntime } from '../site-runtime'
import { testRenderPlugin } from './render-check'
import { clearPluginRuntimes, refreshDefaultPluginRuntimes, replacePluginRuntimes, setDefaultPluginSite, type PluginBlockRuntime, type PluginChromeRuntime } from './runtime'
import { currentSandbox, type Sandbox } from '../demo-sandbox'

const FILE_MISMATCH = 'The stored files do not match this plugin.'
const MANIFEST_INVALID = 'The plugin manifest is not valid.'
const LOAD_FAILED = 'This plugin could not be loaded.'

export interface EnabledPluginLine {
  pluginId: string
  version: string
  contentHash: string
}

/**
 * BUNDLE_ID when nothing is enabled. Otherwise BUNDLE_ID, a hyphen, and the first 12 hex
 * chars of SHA-256 over the sorted lines `pluginId@version contentHash`, joined by a newline
 * with no trailing newline.
 */
export function effectiveBundleId(enabled: readonly EnabledPluginLine[]): string {
  if (!enabled.length) return BUNDLE_ID
  const lines = enabled.map((row) => `${row.pluginId}@${row.version} ${row.contentHash}`).sort()
  const hex = createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12)
  return `${BUNDLE_ID}-${hex}`
}

function bytesOf(value: Buffer | Uint8Array): Buffer {
  return Buffer.isBuffer(value) ? value : Buffer.from(value)
}

type LoadedPlugin = { ok: true; defs: BlockDefinition[]; blocks: PluginBlockRuntime[]; chrome: PluginChromeRuntime | null } | { ok: false; message: string }
type PluginRow = typeof plugins.$inferSelect

function readPlugin(db: Db, row: PluginRow): { ok: false; message: string } | { ok: true; manifest: PluginManifest; files: { path: string; bytes: Buffer }[] } {
  if (row.trust !== 'official' && row.trust !== 'self') return { ok: false, message: MANIFEST_INVALID }
  const stored = db.select().from(pluginFiles).where(and(eq(pluginFiles.siteId, row.siteId), eq(pluginFiles.pluginId, row.pluginId))).all()
  const files = stored.map((file) => ({ path: file.path, bytes: bytesOf(file.bytes) }))
  const hashed = contentHash(files)
  if (hashed.hex !== row.contentHash) return { ok: false, message: FILE_MISMATCH }
  for (const file of stored) {
    const digest = createHash('sha256').update(bytesOf(file.bytes)).digest('hex')
    if (digest !== file.sha256) return { ok: false, message: FILE_MISMATCH }
  }
  const manifestFile = files.find((file) => file.path === 'plugin.json')
  if (!manifestFile) return { ok: false, message: MANIFEST_INVALID }
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifestFile.bytes))
  } catch {
    return { ok: false, message: MANIFEST_INVALID }
  }
  const parsed = parseManifest(raw, new Map(files.map((file) => [file.path, file.bytes])))
  if (!parsed.ok) return { ok: false, message: parsed.issues[0]?.message ?? MANIFEST_INVALID }
  if (parsed.value.manifest.id !== row.pluginId || parsed.value.manifest.version !== row.version) return { ok: false, message: MANIFEST_INVALID }
  return { ok: true, manifest: parsed.value.manifest, files }
}

function blocksOf(row: PluginRow, manifest: Parameters<typeof blockDefinitions>[0], blocks: PluginBlockRuntime[], chrome: PluginChromeRuntime | null): LoadedPlugin {
  return { ok: true, defs: blockDefinitions(manifest, row.trust), blocks, chrome }
}

async function loadOne(db: Db, row: PluginRow): Promise<LoadedPlugin> {
  try {
    const read = readPlugin(db, row)
    if (!read.ok) return read
    const rendered = await testRenderPlugin({ manifest: read.manifest, files: read.files })
    if (!rendered.ok) return { ok: false, message: rendered.message }
    return blocksOf(row, read.manifest, rendered.blocks, rendered.chrome ?? null)
  } catch {
    return { ok: false, message: LOAD_FAILED }
  }
}

function enabledRows(db: Db, siteId: string): PluginRow[] {
  const rows = db.select().from(plugins).where(and(eq(plugins.siteId, siteId), eq(plugins.status, 'enabled'))).all()
  rows.sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0))
  return rows
}

function disableRow(db: Db, row: PluginRow, message: string, now: Date): void {
  db.update(plugins).set({ status: 'disabled', statusMessage: message.slice(0, 300), updatedAt: now.toISOString() }).where(eq(plugins.id, row.id)).run()
  console.error(JSON.stringify({ level: 'error', msg: 'plugin disabled on boot', pluginId: String(row.pluginId).slice(0, 64) }))
}

function gather(db: Db, rows: PluginRow[], loaded: LoadedPlugin[], now: Date): { registry: BlockRegistry; runtimes: PluginBlockRuntime[]; chrome: PluginChromeRuntime[] } {
  const defs: BlockDefinition[] = []
  const runtimes: PluginBlockRuntime[] = []
  const chrome: PluginChromeRuntime[] = []
  const seen = new Set<string>()
  rows.forEach((row, index) => {
    const one = loaded[index]
    if (!one?.ok) {
      disableRow(db, row, one?.message ?? LOAD_FAILED, now)
      return
    }
    const fresh = one.defs.filter((def) => !seen.has(def.type))
    if (fresh.length !== one.defs.length) {
      disableRow(db, row, 'This block type is already registered.', now)
      return
    }
    for (const def of fresh) seen.add(def.type)
    defs.push(...fresh)
    const saved = db.select().from(pluginSettings).where(and(eq(pluginSettings.siteId, row.siteId), eq(pluginSettings.pluginId, row.pluginId))).get()
    const savedDoc = saved?.doc && typeof saved.doc === 'object' && !Array.isArray(saved.doc) ? saved.doc : {}
    for (const block of one.blocks) {
      block.settings = { ...block.settings, ...savedDoc }
      block.siteCss = saved?.css ?? ''
      runtimes.push(block)
    }
    if (one.chrome) {
      one.chrome.settings = { ...one.chrome.settings, ...savedDoc }
      one.chrome.siteCss = saved?.css ?? ''
      chrome.push(one.chrome)
    }
  })
  return { registry: createDefaultRegistry(defs), runtimes, chrome }
}

/** Re-check enabled rows, disable the ones that fail, and return the registry and block runtimes of the rest. */
export async function loadEnabledPlugins(db: Db, siteId: string, now: Date): Promise<{ registry: BlockRegistry; runtimes: PluginBlockRuntime[]; chrome: PluginChromeRuntime[] }> {
  const rows = enabledRows(db, siteId)
  const loaded: LoadedPlugin[] = []
  for (const row of rows) loaded.push(await loadOne(db, row))
  return gather(db, rows, loaded, now)
}

/**
 * Run the boot check for this open: render each enabled plugin, disable a row that fails, and keep the result
 * on the runtime. Idempotent per open. A plugin change that lands first is left in place.
 * Demo sandboxes keep their plugins on the sandbox, not on this runtime.
 */
export function ensureSitePlugins(rt: SiteRuntime, now = new Date()): Promise<void> {
  if (currentSandbox()) return Promise.resolve()
  if (rt.pluginsReady) return rt.pluginsReady
  const token = rt.pluginToken
  const job = loadEnabledPlugins(rt.handle.db, rt.siteId, now).then((loaded) => {
    if (rt.pluginToken !== token) return
    replacePluginRuntimes(loaded.runtimes, rt.siteId, loaded.chrome)
    rt.registry = loaded.registry
  })
  rt.pluginsReady = job
  job.catch((error: unknown) => {
    if (rt.pluginsReady === job) rt.pluginsReady = null
    console.error(JSON.stringify({ level: 'error', msg: 'plugins did not load', siteId: rt.siteId, error: error instanceof Error ? error.message : String(error) }))
  })
  return job
}

/** Re-check enabled rows and make them this site's registry and runtimes. */
export async function syncEnabledPlugins(db: Db, siteId: string, now: Date): Promise<BlockRegistry> {
  const { registry, runtimes, chrome } = await loadEnabledPlugins(db, siteId, now)
  replacePluginRuntimes(runtimes, siteId, chrome)
  return registry
}

/** Load a demo sandbox's plugins from its own database into the sandbox. Cached until the plugins change. */
export async function ensureSandboxPlugins(sandbox: Sandbox, now: Date = new Date()): Promise<BlockRegistry> {
  if (sandbox.plugins) return sandbox.plugins.registry
  const { registry, runtimes, chrome } = await loadEnabledPlugins(sandbox.handle.db, sandbox.siteId, now)
  sandbox.plugins = {
    registry,
    runtimes: new Map(runtimes.map((block) => [block.storedType, block])),
    chrome: new Map(chrome.map((item) => [item.pluginId, item])),
  }
  return registry
}

export async function applyPluginRegistry(ctx: ServiceCtx): Promise<BlockRegistry> {
  const sandbox = currentSandbox()
  if (sandbox) {
    sandbox.plugins = undefined
    const registry = await ensureSandboxPlugins(sandbox, ctx.now())
    ctx.registry = registry
    return registry
  }
  const registry = await syncEnabledPlugins(ctx.db, ctx.siteId, ctx.now())
  setBlockRegistry(registry, ctx.siteId)
  ctx.registry = registry
  return registry
}

/** Boot hook. No site yet: leave the core registry in place and drop plugin runtimes. */
export async function bootPlugins(db: Db, now: Date = new Date()): Promise<void> {
  const siteId = siteIdOfFile(db)
  setDefaultPluginSite(siteId)
  if (!siteId) {
    clearPluginRuntimes()
    setBlockRegistry(createDefaultRegistry())
    return
  }
  const rt = tryDefaultRuntime()
  if (rt?.siteId === siteId) {
    await ensureSitePlugins(rt, now)
    refreshDefaultPluginRuntimes()
    setBlockRegistry(rt.registry, siteId)
    return
  }
  setBlockRegistry(await syncEnabledPlugins(db, siteId, now), siteId)
}
