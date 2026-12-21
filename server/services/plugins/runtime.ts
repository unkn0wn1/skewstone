// Compiled plugin blocks for the process. renderPageHtml does not read the database.
import type { EndpointFieldRef } from '../../../shared/plugins/endpoint'
import type { ComputedField, PluginHead } from '../../../shared/plugins/manifest'
import type { CompiledTemplate } from '../../../shared/plugins/template'
import type { ComputedValue } from '../../../shared/plugins/compute'
import { currentSandbox } from '../demo-sandbox'

export interface PluginBlockRuntime {
  storedType: string
  pluginId: string
  css: string
  /** The site's own CSS for this plugin (Settings, Plugins), emitted after the package's. */
  siteCss?: string
  head: PluginHead[]
  csp: { img: string[]; frame: string[]; connect: string[]; font: string[]; script?: string[] }
  /** Public paths of this plugin's same-origin scripts, once per plugin on a page. */
  scripts?: string[]
  settings: Record<string, unknown>
  /** Endpoint settings to stamp on the published block. Absent on runtimes built before this. */
  endpointFields?: EndpointFieldRef[]
  computed: ComputedField[]
  imageSlots?: Record<string, { width: number; height: number }>
  render: CompiledTemplate
}

/** One header or footer plugin, compiled for a single site. */
export interface PluginChromeRuntime {
  pluginId: string
  slot: 'header' | 'footer'
  overHero: boolean
  css: string
  /** The site's own CSS for this plugin, emitted after the package's. */
  siteCss?: string
  head: PluginHead[]
  csp: { img: string[]; frame: string[]; script: string[]; connect: string[]; font: string[] }
  scripts: string[]
  settings: Record<string, unknown>
  render: CompiledTemplate
}

// Multisite stage 4 (ADR 0025): runtimes are kept per site, so site A's plugin blocks never appear on or clash with
// site B's, and two versions of one plugin can be loaded at once. `current` is the default (legacy) site's map, read by
// callers that do not say which site they mean. A named site never falls through to `current`.
const bySite = new Map<string, Map<string, PluginBlockRuntime>>()
const bySiteChrome = new Map<string, Map<string, PluginChromeRuntime>>()
let defaultSite: string | null = null
let current = new Map<string, PluginBlockRuntime>()
let currentChrome = new Map<string, PluginChromeRuntime>()

/** Which site the site-less calls mean (site #1). Set at boot. */
export function setDefaultPluginSite(siteId: string | null): void {
  defaultSite = siteId
}

export function replacePluginRuntimes(blocks: readonly PluginBlockRuntime[], siteId?: string, chrome: readonly PluginChromeRuntime[] = []): void {
  const next = new Map<string, PluginBlockRuntime>()
  for (const block of blocks) next.set(block.storedType, block)
  const nextChrome = new Map<string, PluginChromeRuntime>()
  for (const item of chrome) nextChrome.set(item.pluginId, item)
  if (siteId) {
    bySite.set(siteId, next)
    bySiteChrome.set(siteId, nextChrome)
  }
  if (!siteId || defaultSite === null || siteId === defaultSite) {
    current = next
    currentChrome = nextChrome
  }
}

/** Copy the default site's map back onto `current` after a load that ran before the default site was chosen. */
export function refreshDefaultPluginRuntimes(): void {
  if (!defaultSite) return
  const site = bySite.get(defaultSite)
  if (site) current = site
  const chrome = bySiteChrome.get(defaultSite)
  if (chrome) currentChrome = chrome
}

export function clearPluginRuntimes(siteId?: string): void {
  if (siteId) {
    bySite.delete(siteId)
    bySiteChrome.delete(siteId)
    if (siteId !== defaultSite && defaultSite !== null) return
  } else {
    bySite.clear()
    bySiteChrome.clear()
  }
  current = new Map()
  currentChrome = new Map()
}

export function getPluginRuntime(storedType: string, siteId?: string): PluginBlockRuntime | undefined {
  // In demo mode each visitor's plugins live in their own sandbox database, not in the process map.
  const sandbox = currentSandbox()
  if (sandbox) return sandbox.plugins?.runtimes.get(storedType)
  if (siteId) return bySite.get(siteId)?.get(storedType)
  return current.get(storedType)
}

export function getPluginChromeRuntime(pluginId: string, siteId?: string): PluginChromeRuntime | undefined {
  const sandbox = currentSandbox()
  if (sandbox) return sandbox.plugins?.chrome.get(pluginId)
  if (siteId) return bySiteChrome.get(siteId)?.get(pluginId)
  return currentChrome.get(pluginId)
}

/**
 * A site's plugin blocks for a render context.
 * Undefined in a demo sandbox, so the renderer reads that sandbox's own map.
 * An empty object when this site has no loaded map, so it does not render another site's blocks.
 */
export function pluginRuntimesFor(siteId: string): Record<string, PluginBlockRuntime> | undefined {
  if (currentSandbox()) return undefined
  const site = bySite.get(siteId)
  return site ? Object.fromEntries(site) : {}
}

/**
 * A site's header and footer plugins, keyed by plugin id.
 * Undefined in a demo sandbox, so the renderer reads that sandbox's own map.
 * An empty object when this site has no loaded map. Never another site's chrome, and never `currentChrome`.
 */
export function pluginChromeRuntimesFor(siteId: string): Record<string, PluginChromeRuntime> | undefined {
  if (currentSandbox()) return undefined
  const site = bySiteChrome.get(siteId)
  return site ? Object.fromEntries(site) : {}
}

export type { ComputedValue }
