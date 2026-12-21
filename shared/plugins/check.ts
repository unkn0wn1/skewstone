// Static checks for a plugin package: the manifest, each block's template and CSS. No rendering, no network, no
// signing. Shared by the plugin starter CLI (create-skewstone-plugin), the agent tools and the install path, which adds a
// test render on top (server/services/plugins/render-check.ts).
import { offScaleBreakpointWarnings } from '../breakpoints'
import { CssRejected, cssIssueMessage, sanitizeCss } from '../css/sanitize'
import type { FieldIssue } from '../issues'
import { compileChromeTemplate } from './chrome-template'
import { parseManifest, type PluginManifest } from './manifest'
import { compileObjectSchema, type CompiledField } from './schema-subset'
import { templateFieldsFrom } from './setting-fields'
import { compileTemplate, TemplateRejected, type TemplateSetting } from './template'

export type PluginCheck =
  | { ok: true; manifest: PluginManifest; warnings: FieldIssue[] }
  | { ok: false; issues: FieldIssue[]; warnings: FieldIssue[] }

function pluginCssWarnings(manifest: PluginManifest, files: Map<string, Buffer>): FieldIssue[] {
  const warnings: FieldIssue[] = []
  const paths = [
    ...manifest.blocks.flatMap((block) => (block.css ? [block.css] : [])),
    ...(manifest.chrome?.css ? [manifest.chrome.css] : []),
  ]
  for (const path of paths) {
    const css = utf8(files.get(path))
    if (css) warnings.push(...offScaleBreakpointWarnings(css, path))
  }
  return warnings
}

export function settingInfo(manifest: PluginManifest): { values: Record<string, unknown>; kinds: TemplateSetting[] } {
  const values: Record<string, unknown> = {}
  if (!manifest.settings) return { values, kinds: [] }
  const compiled = compileObjectSchema(manifest.settings, { path: 'settings', mode: 'settings' })
  for (const field of compiled.settingsFields) {
    if (field.hasDefault) values[field.key] = field.defaultValue
  }
  return { values, kinds: templateFieldsFrom(manifest.settings, compiled) }
}

function chromeSettings(manifest: PluginManifest): CompiledField[] {
  if (!manifest.settings) return []
  return compileObjectSchema(manifest.settings, { path: 'settings', mode: 'settings' }).fields
}

function utf8(bytes: Buffer | undefined): string | null {
  if (!bytes) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

function checkChromeFiles(manifest: PluginManifest, files: Map<string, Buffer>, issues: FieldIssue[]) {
  if (!manifest.chrome || (manifest.slot !== 'header' && manifest.slot !== 'footer')) return
  const chrome = manifest.chrome
  const source = utf8(files.get(chrome.template))
  if (source === null) {
    issues.push({ path: chrome.template, message: 'This template is missing or not UTF-8.' })
  } else {
    try {
      compileChromeTemplate(source, { slot: manifest.slot, settings: chromeSettings(manifest) })
    } catch (error) {
      if (error instanceof TemplateRejected) issues.push({ path: chrome.template, message: `Line ${error.line}, column ${error.column}: ${error.message}` })
      else throw error
    }
  }
  if (!chrome.css) return
  const css = utf8(files.get(chrome.css))
  if (css === null) issues.push({ path: chrome.css, message: 'This CSS file is missing or not UTF-8.' })
  else {
    try {
      sanitizeCss(css, { scope: 'chrome', chromePluginId: manifest.id, mode: 'check' })
    } catch (error) {
      if (error instanceof CssRejected) issues.push({ path: chrome.css, message: cssIssueMessage(error) })
      else throw error
    }
  }
}

/** Check plugin files (path to bytes or text). Returns the parsed manifest, or every problem found with its path. */
export function checkPluginFiles(input: ReadonlyMap<string, Buffer | string> | Record<string, string>): PluginCheck {
  const entries = input instanceof Map ? [...input.entries()] : Object.entries(input)
  const files = new Map(entries.map(([path, value]) => [path, typeof value === 'string' ? Buffer.from(value, 'utf8') : value]))
  const manifestText = utf8(files.get('plugin.json'))
  if (manifestText === null) return { ok: false, issues: [{ path: 'plugin.json', message: 'Add plugin.json (UTF-8 JSON).' }], warnings: [] }
  let raw: unknown
  try {
    raw = JSON.parse(manifestText)
  } catch {
    return { ok: false, issues: [{ path: 'plugin.json', message: 'plugin.json is not valid JSON.' }], warnings: [] }
  }
  const parsed = parseManifest(raw, files)
  if (!parsed.ok) return { ok: false, issues: parsed.issues, warnings: [] }
  const manifest = parsed.value.manifest
  const settings = settingInfo(manifest)
  const issues: FieldIssue[] = []
  for (const block of manifest.blocks) {
    const source = utf8(files.get(block.template))
    if (source === null) {
      issues.push({ path: block.template, message: 'This template is missing or not UTF-8.' })
      continue
    }
    if (block.css) {
      const css = utf8(files.get(block.css))
      if (css === null) issues.push({ path: block.css, message: 'This CSS file is missing or not UTF-8.' })
      else {
        try {
          sanitizeCss(css, { scope: 'plugin', pluginType: `${manifest.id}/${block.type}`, mode: 'check' })
        } catch (error) {
          if (error instanceof CssRejected) issues.push({ path: block.css, message: cssIssueMessage(error) })
          else throw error
        }
      }
    }
    const compiled = compileObjectSchema(block.props, { path: 'props', mode: 'block' })
    try {
      compileTemplate(source, { fields: compiled.fields, computed: block.computed, settings: settings.kinds, imageSlots: block.imageSlots })
    } catch (error) {
      if (error instanceof TemplateRejected) issues.push({ path: block.template, message: `Line ${error.line}, column ${error.column}: ${error.message}` })
      else throw error
    }
  }
  checkChromeFiles(manifest, files, issues)
  const warnings = pluginCssWarnings(manifest, files)
  return issues.length ? { ok: false, issues, warnings } : { ok: true, manifest, warnings }
}
