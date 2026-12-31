// Plain-English labels, type classification and size formatting for plugins.
// Shared between server and browser; imports nothing from server/ or app/.
import type { FieldIssue } from '../issues'

export const SETTINGS_META_KEYS = ['label', 'title', 'help', 'description'] as const

function readOptMeta(node: Record<string, unknown>, keys: [string, string], max: number, path: string, issues: FieldIssue[]): string | undefined {
  const key = node[keys[0]] !== undefined ? keys[0] : node[keys[1]] !== undefined ? keys[1] : null
  if (!key) return undefined
  const value = node[key]
  if (typeof value !== 'string' || value.length > max || (keys[0] === 'label' && value.trim().length < 1)) {
    issues.push({ path: `${path}.${key}`, message: `Keep the ${keys[0]} under ${max} characters.` })
    return undefined
  }
  return value.trim() || undefined
}

export function readSettingsFieldMeta(node: Record<string, unknown>, path: string, issues: FieldIssue[]): { label?: string; help?: string } {
  const label = readOptMeta(node, ['label', 'title'], 120, path, issues)
  const help = readOptMeta(node, ['help', 'description'], 300, path, issues)
  return { ...(label ? { label } : {}), ...(help ? { help } : {}) }
}

export interface PluginPermissionInfo {
  key: string
  text: string
  unknown: boolean
}

export type PluginTypeKind = 'page' | 'header' | 'footer' | 'api'

export interface PluginTypeInfo {
  kind: PluginTypeKind
  label: string
  matchesApi: boolean
}

const ACRONYMS = new Set(['cta', 'url', 'api', 'id', 'css', 'js'])

const PERMISSION_LABELS: Record<string, string> = {
  blocks: 'Adds sections editors can place on pages',
  chrome: 'Can replace the site header and footer',
  head: 'Can add tags to the top of every page, such as meta tags or styles',
  settings: 'Has settings admins can change',
}

export const CSP_DIRECTIVE_LABELS: Record<string, string> = {
  img: 'Images',
  frame: 'Frames (embedded pages)',
  script: 'Scripts',
  connect: 'Data connections',
  font: 'Fonts',
  head: 'Page head',
}

export const CSP_DIRECTIVE_ORDER = ['img', 'frame', 'script', 'connect', 'font', 'head'] as const

function splitWords(raw: string): string[] {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * Turn a camelCase or snake_case setting key into sentence case.
 * Keeps common acronyms uppercase (CTA, URL, API, ID, CSS, JS) and rewrites
 * trailing Href/Url into "link" (e.g. newsletterHref -> "Newsletter link").
 */
export function humanizeSettingKey(key: string): string {
  const words = splitWords(key)
  if (!words.length) return key
  const last = words[words.length - 1]!.toLowerCase()
  if (last === 'href' || (last === 'url' && words.length > 1)) {
    words[words.length - 1] = 'link'
  }
  const formatted = words.map((word, index) => {
    const lower = word.toLowerCase()
    if (ACRONYMS.has(lower)) return lower.toUpperCase()
    if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1)
    return lower
  })
  return formatted.join(' ')
}

export function settingFieldLabel(field: { key: string; label?: string }): string {
  const explicit = field.label?.trim()
  return explicit || humanizeSettingKey(field.key)
}

export function describePermission(key: string): PluginPermissionInfo {
  const known = PERMISSION_LABELS[key]
  if (known) return { key, text: known, unknown: false }
  return {
    key,
    text: `Asks for "${key}", which Skewstone doesn't recognise. Check with the plugin's author before turning it on.`,
    unknown: true,
  }
}

export function directiveLabel(directive: string): string {
  return CSP_DIRECTIVE_LABELS[directive] ?? directive
}

export function classifyPluginType(plugin: {
  slot?: 'section' | 'header' | 'footer'
  endpoints?: readonly unknown[]
  blockTypes?: readonly unknown[]
}): PluginTypeInfo {
  if (plugin.slot === 'header') return { kind: 'header', label: 'Header', matchesApi: false }
  if (plugin.slot === 'footer') return { kind: 'footer', label: 'Footer', matchesApi: false }
  const hasEndpoints = (plugin.endpoints?.length ?? 0) > 0
  const hasBlocks = (plugin.blockTypes?.length ?? 0) > 0
  if (hasEndpoints && !hasBlocks) return { kind: 'api', label: 'API', matchesApi: true }
  return { kind: 'page', label: 'Page section', matchesApi: hasEndpoints }
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

/** Turn a plural list label into a singular card heading, e.g. "Badges" -> "Badge". */
export function singularListLabel(key: string, label?: string): string {
  const base = settingFieldLabel({ key, label }).trim()
  if (/ies$/i.test(base) && base.length > 3) return `${base.slice(0, -3)}y`
  if (/ses$/i.test(base) && base.length > 3) return base.slice(0, -2)
  if (/s$/i.test(base) && !/ss$/i.test(base) && base.length > 2) return base.slice(0, -1)
  return base || 'Item'
}
