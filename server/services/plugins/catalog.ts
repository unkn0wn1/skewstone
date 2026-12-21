// Enabled plugin blocks for the editor. Field specs use the same Zod walk as core sections.
import type { BlockRegistry } from '#shared/blocks/registry'
import { describeProps, type PluginCatalogBlock, type PluginCatalogChrome } from '#shared/blocks/fields'
import { listEnabledPlugins } from '../../repos/plugins'
import type { ServiceCtx } from '../context'
import { getPluginChromeRuntime } from './runtime'

export function pluginCatalog(registry: BlockRegistry): PluginCatalogBlock[] {
  const blocks: PluginCatalogBlock[] = []
  for (const def of registry.list()) {
    if (!def.plugin) continue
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
    })
  }
  return blocks
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Enabled header and footer plugins that actually loaded. A turned-off or broken package is not offered. */
export function chromeCatalog(ctx: ServiceCtx): PluginCatalogChrome[] {
  const rows = listEnabledPlugins(ctx.db, ctx.siteId)
  const chrome: PluginCatalogChrome[] = []
  for (const row of rows) {
    const manifest = isRecord(row.manifestJson) ? row.manifestJson : {}
    const slot = manifest.slot === 'header' || manifest.slot === 'footer' ? manifest.slot : null
    if (!slot) continue
    const runtime = getPluginChromeRuntime(row.pluginId, ctx.siteId)
    if (!runtime || runtime.slot !== slot) continue
    const fields = isRecord(manifest.settings) && isRecord(manifest.settings.fields) ? manifest.settings.fields : {}
    chrome.push({
      pluginId: row.pluginId,
      name: row.name,
      slot: runtime.slot,
      trust: row.trust === 'official' ? 'Official' : 'Self-installed',
      version: row.version,
      overHero: runtime.overHero === true,
      hasSettings: Object.keys(fields).length > 0,
    })
  }
  chrome.sort((a, b) => a.name.localeCompare(b.name) || a.pluginId.localeCompare(b.pluginId))
  return chrome
}
