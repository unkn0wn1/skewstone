// Enabled plugin blocks and chrome plugins for the editor, including read-only contract metadata.
import type { BlockRegistry } from '#shared/blocks/registry'
import { describeProps, type PluginCatalogBlock, type PluginCatalogChrome } from '#shared/blocks/fields'
import type { PluginContractEndpoint, PluginContractSummary } from '#shared/plugins/contracts'
import type { PluginEndpoint } from '#shared/plugins/endpoint'
import type { PluginManifest, PluginOrigin } from '#shared/plugins/manifest'
import { pluginScriptSrc } from '#shared/plugins/script-src'
import { listEnabledPlugins, listPluginScriptSizes, listPluginSettingsDocs, type PluginRecord } from '../../repos/plugins'
import type { ServiceCtx } from '../context'
import { getPluginChromeRuntime } from './runtime'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function manifestOrigins(manifest: Partial<PluginManifest>): PluginOrigin[] {
  const origins: PluginOrigin[] = []
  const csp = manifest.csp
  for (const directive of ['img', 'frame', 'script', 'connect', 'font'] as const) {
    for (const origin of csp?.[directive] ?? []) origins.push({ directive, origin })
  }
  for (const entry of manifest.head ?? []) {
    if (entry?.tag === 'link' && /^\{\{settings\.[A-Za-z][A-Za-z0-9]{0,31}\}\}$/.test(entry.href)) {
      origins.push({ directive: 'head', origin: entry.href })
    }
  }
  return origins
}

function configuredEndpointUrls(manifest: Partial<PluginManifest>, doc: Record<string, unknown> | undefined): Map<string, string> {
  const urls = new Map<string, string>()
  if (!doc || !isRecord(manifest.settings) || !isRecord(manifest.settings.fields)) return urls
  for (const [key, node] of Object.entries(manifest.settings.fields)) {
    if (!isRecord(node) || node.type !== 'endpoint' || typeof node.endpoint !== 'string') continue
    const val = doc[key]
    if (typeof val === 'string' && val.trim()) urls.set(node.endpoint, val.trim())
  }
  return urls
}

function contractForRow(
  row: PluginRecord,
  sizes: Map<string, number> | undefined,
  settingsDoc: Record<string, unknown> | undefined,
): PluginContractSummary {
  const manifest = isRecord(row.manifestJson) ? (row.manifestJson as Partial<PluginManifest>) : {}
  const scripts = Array.isArray(manifest.scripts) ? manifest.scripts.filter((s): s is string => typeof s === 'string') : []
  const scriptFiles = scripts.map((path) => ({ path, url: pluginScriptSrc(row.pluginId, path), size: sizes?.get(path) ?? 0 }))
  const urls = configuredEndpointUrls(manifest, settingsDoc)
  const rawEndpoints = Array.isArray(manifest.endpoints) ? (manifest.endpoints as PluginEndpoint[]) : []
  const endpoints: PluginContractEndpoint[] = rawEndpoints.map((ep) => ({
    ...ep,
    configuredUrl: urls.get(ep.name) ?? null,
  }))
  return {
    pluginId: row.pluginId,
    pluginName: row.name,
    pluginVersion: row.version,
    endpoints,
    scripts,
    scriptFiles,
    origins: manifestOrigins(manifest),
  }
}

function contractMap(ctx: ServiceCtx): Map<string, PluginContractSummary> {
  const rows = listEnabledPlugins(ctx.db, ctx.siteId)
  const sizesByPlugin = listPluginScriptSizes(ctx.db, ctx.siteId)
  const settingsByPlugin = listPluginSettingsDocs(ctx.db, ctx.siteId)
  const map = new Map<string, PluginContractSummary>()
  for (const row of rows) {
    map.set(row.pluginId, contractForRow(row, sizesByPlugin.get(row.pluginId), settingsByPlugin.get(row.pluginId)))
  }
  return map
}

export function pluginCatalog(registry: BlockRegistry, ctx?: ServiceCtx): PluginCatalogBlock[] {
  const contracts = ctx ? contractMap(ctx) : null
  const blocks: PluginCatalogBlock[] = []
  for (const def of registry.list()) {
    if (!def.plugin) continue
    const contract = contracts?.get(def.plugin.id)
    blocks.push({
      type: def.type,
      label: def.label,
      category: def.category,
      ...(def.group ? { group: def.group } : {}),
      trust: def.plugin.trust === 'official' ? 'Official' : 'Self-installed',
      version: def.version,
      sample: def.sample as Record<string, unknown>,
      imageSlots: def.imageSlots ?? {},
      fields: describeProps(def.props),
      slot: 'section',
      pluginId: def.plugin.id,
      ...(contract
        ? {
            pluginName: contract.pluginName,
            pluginVersion: contract.pluginVersion,
            endpoints: contract.endpoints,
            scripts: contract.scripts,
            scriptFiles: contract.scriptFiles,
            origins: contract.origins,
          }
        : {}),
    })
  }
  return blocks
}

/** Enabled header and footer plugins that actually loaded. A turned-off or broken package is not offered. */
export function chromeCatalog(ctx: ServiceCtx): PluginCatalogChrome[] {
  const rows = listEnabledPlugins(ctx.db, ctx.siteId)
  const sizesByPlugin = listPluginScriptSizes(ctx.db, ctx.siteId)
  const settingsByPlugin = listPluginSettingsDocs(ctx.db, ctx.siteId)
  const chrome: PluginCatalogChrome[] = []
  for (const row of rows) {
    const manifest = isRecord(row.manifestJson) ? row.manifestJson : {}
    const slot = manifest.slot === 'header' || manifest.slot === 'footer' ? manifest.slot : null
    if (!slot) continue
    const runtime = getPluginChromeRuntime(row.pluginId, ctx.siteId)
    if (!runtime || runtime.slot !== slot) continue
    const fields = isRecord(manifest.settings) && isRecord(manifest.settings.fields) ? manifest.settings.fields : {}
    const contract = contractForRow(row, sizesByPlugin.get(row.pluginId), settingsByPlugin.get(row.pluginId))
    chrome.push({
      pluginId: row.pluginId,
      name: row.name,
      slot: runtime.slot,
      trust: row.trust === 'official' ? 'Official' : 'Self-installed',
      version: row.version,
      overHero: runtime.overHero === true,
      hasSettings: Object.keys(fields).length > 0,
      pluginName: contract.pluginName,
      pluginVersion: contract.pluginVersion,
      endpoints: contract.endpoints,
      scripts: contract.scripts,
      scriptFiles: contract.scriptFiles,
      origins: contract.origins,
    })
  }
  chrome.sort((a, b) => a.name.localeCompare(b.name) || a.pluginId.localeCompare(b.pluginId))
  return chrome
}
