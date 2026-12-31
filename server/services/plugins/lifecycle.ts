// Enable, disable, settings, uninstall, and proposal review. Install stays in install.ts.
import { and, eq } from 'drizzle-orm'
import type { BlockRegistry } from '../../../shared/blocks/registry'
import { hasPrefix } from '../../../shared/ids'
import { zodIssues, type FieldIssue } from '../../../shared/issues'
import { checkEndpointReply, type PluginEndpoint } from '../../../shared/plugins/endpoint'
import { cspOriginList, headLinkAllowed, headSettingName, type PluginManifest, type PluginOrigin } from '../../../shared/plugins/manifest'
import { compileObjectSchema, type CompiledField, type CompiledSchema } from '../../../shared/plugins/schema-subset'
import { pluginScriptSrc } from '../../../shared/plugins/script-src'
import { decideTrust } from '../../../shared/plugins/signature'
import { CssRejected, cssIssueMessage, PLUGIN_CSS_PAGE_MAX_BYTES, sanitizeCss } from '../../../shared/css/sanitize'
import { can } from '../../../shared/roles'
import { pluginFiles, pluginProposals, pluginSettings, plugins } from '../../db/schema'
import { listPluginScriptSizes, listPluginUsage, type PluginUsage } from '../../repos/plugins'
import { audit } from '../audit'
import { inTx, iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'
import { queuePluginRebuild } from '../publish'
import { publicOriginOf } from '../site-host'
import { reviewEndpointSave } from './endpoint-settings'
import { adminConfirmsPluginOrigins, installPluginArchive, type InstallResult } from './install'
import { allowPluginBlocksOnPageTypes } from './page-types'
import { officialKeys } from './official-keys'
import { applyPluginRegistry } from './load'
import { getPluginChromeRuntime, getPluginRuntime } from './runtime'

const CONFIRM_PHRASE = 'remove plugin data'

export type TrustLabel = 'Official' | 'Self-installed'

export interface PluginSettingItemField {
  key: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'image' | 'link'
  label?: string
  help?: string
  options?: string[]
}

export interface PluginSettingField {
  key: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'endpoint' | 'image' | 'link' | 'list'
  label?: string
  help?: string
  /** The backend name, when type is endpoint. */
  endpoint?: string
  options?: string[]
  /** List cap, when type is list. */
  max?: number
  /** Fields on each list item, when type is list. */
  item?: PluginSettingItemField[]
  value: unknown
}

export interface PluginScriptFile {
  path: string
  url: string
  size: number
}

export interface PluginListItem {
  id: string
  pluginId: string
  name: string
  description?: string
  version: string
  trust: TrustLabel
  permissions: string[]
  origins: PluginOrigin[]
  /** Archive paths of same-origin scripts this package ships. Empty when there are none. */
  scripts: string[]
  /** Public URLs and stored byte sizes for each script file. */
  scriptFiles: PluginScriptFile[]
  status: 'enabled' | 'disabled' | 'pending_owner'
  settings: PluginSettingField[]
  /** Backends this package declares. Empty when it declares none. */
  endpoints: PluginEndpoint[]
  /** Block types this plugin adds, as stored on pages ("plugin-id/Type"). */
  blockTypes: string[]
  /** Where this package is drawn. Omitted on an old manifest means a page section. */
  slot: 'section' | 'header' | 'footer'
  /** The site's own CSS for this plugin's blocks, on top of the package's. Empty when there is none. */
  css: string
  /** Pages and site parts currently referencing this plugin. */
  usage: PluginUsage
}

export interface PluginProposalItem {
  id: string
  agentLabel: string
  pluginId: string
  version: string
  trust: TrustLabel
  reason: string
}

type PluginRow = typeof plugins.$inferSelect

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function trustLabel(trust: 'official' | 'self'): TrustLabel {
  return trust === 'official' ? 'Official' : 'Self-installed'
}

function chromeSlot(slot: string | undefined): 'section' | 'header' | 'footer' {
  return slot === 'header' || slot === 'footer' ? slot : 'section'
}

function asManifest(row: PluginRow): PluginManifest {
  if (!isRecord(row.manifestJson)) {
    return {
      id: row.pluginId,
      name: row.name,
      version: row.version,
      sitebuilder: row.coreRange,
      permissions: row.permissionsJson as PluginManifest['permissions'],
      csp: { img: [], frame: [], script: [], connect: [], font: [] },
      scripts: [],
      blocks: [],
      head: [],
      slot: 'section',
    }
  }
  return row.manifestJson as unknown as PluginManifest
}

function cspOf(manifest: PluginManifest): PluginManifest['csp'] {
  return {
    img: manifest.csp?.img ?? [],
    frame: manifest.csp?.frame ?? [],
    script: manifest.csp?.script ?? [],
    connect: manifest.csp?.connect ?? [],
    font: manifest.csp?.font ?? [],
  }
}

function originsOf(row: PluginRow): PluginOrigin[] {
  const manifest = asManifest(row)
  const csp = cspOf(manifest)
  const origins: PluginOrigin[] = []
  for (const directive of ['img', 'frame', 'script', 'connect', 'font'] as const) {
    for (const origin of csp[directive]) origins.push({ directive, origin })
  }
  for (const entry of manifest.head ?? []) {
    if (entry?.tag === 'link' && /^\{\{settings\.[A-Za-z][A-Za-z0-9]{0,31}\}\}$/.test(entry.href)) {
      origins.push({ directive: 'head', origin: entry.href })
    }
  }
  return origins
}

function assertLoaded(registry: BlockRegistry, manifest: PluginManifest): void {
  for (const block of manifest.blocks ?? []) {
    if (!registry.has(`${manifest.id}/${block.type}`)) {
      throw new AppError('validation_failed', 'This plugin could not be loaded.', [{ path: '(plugin)', message: 'This plugin could not be loaded.' }])
    }
  }
}

function findPlugin(ctx: ServiceCtx, id: string): PluginRow | undefined {
  const byRow = ctx.db.select().from(plugins).where(and(eq(plugins.siteId, ctx.siteId), eq(plugins.id, id))).get()
  if (byRow) return byRow
  return ctx.db.select().from(plugins).where(and(eq(plugins.siteId, ctx.siteId), eq(plugins.pluginId, id))).get()
}

function requirePlugin(ctx: ServiceCtx, id: string): PluginRow {
  const row = findPlugin(ctx, id)
  if (!row) throw notFound('That plugin')
  return row
}

function bytesOf(value: Buffer | Uint8Array | null | undefined): Buffer | null {
  if (!value) return null
  return Buffer.isBuffer(value) ? value : Buffer.from(value)
}

function signatureText(signature: Buffer | null): string | null {
  if (!signature || signature.length === 0) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(signature)
  } catch {
    return ''
  }
}

function proposalTrust(row: typeof pluginProposals.$inferSelect): TrustLabel {
  const verdict = decideTrust({
    signature: signatureText(bytesOf(row.signature)),
    contentHash: Buffer.from(row.contentHash, 'hex'),
    pluginId: row.pluginId,
    version: row.version,
    keys: officialKeys(),
  })
  return verdict.ok ? trustLabel(verdict.trust) : 'Self-installed'
}

function storedAt(doc: Record<string, unknown>, key: string): { present: boolean; value: unknown } {
  const present = Object.prototype.hasOwnProperty.call(doc, key)
  return { present, value: present ? doc[key] : null }
}

function fieldMeta(node: Record<string, unknown>): { label?: string; help?: string } {
  const label = typeof node.label === 'string' && node.label.trim() ? node.label.trim() : typeof node.title === 'string' && node.title.trim() ? node.title.trim() : undefined
  const help = typeof node.help === 'string' && node.help.trim() ? node.help.trim() : typeof node.description === 'string' && node.description.trim() ? node.description.trim() : undefined
  return { ...(label ? { label } : {}), ...(help ? { help } : {}) }
}

function listItemFields(children: CompiledField[]): PluginSettingItemField[] {
  const items: PluginSettingItemField[] = []
  for (const child of children) {
    if (child.type !== 'string' && child.type !== 'number' && child.type !== 'boolean' && child.type !== 'enum' && child.type !== 'image' && child.type !== 'link') continue
    items.push({
      key: child.name,
      type: child.type,
      ...(child.label ? { label: child.label } : {}),
      ...(child.help ? { help: child.help } : {}),
      ...(child.options ? { options: child.options } : {}),
    })
  }
  return items
}

function oneSetting(field: { key: string; hasDefault: boolean; defaultValue?: unknown }, node: Record<string, unknown>, doc: Record<string, unknown>, children: CompiledField[]): PluginSettingField | null {
  const type = node.type
  const meta = fieldMeta(node)
  const { present, value } = storedAt(doc, field.key)
  if (type === 'endpoint' && typeof node.endpoint === 'string') return { key: field.key, type: 'endpoint', ...meta, endpoint: node.endpoint, value }
  if (type === 'image' || type === 'link') return { key: field.key, type, ...meta, value }
  if (type === 'list') {
    const max = typeof node.max === 'number' ? node.max : undefined
    return { key: field.key, type: 'list', ...meta, ...(max === undefined ? {} : { max }), item: listItemFields(children), value: present ? value : [] }
  }
  if (type !== 'string' && type !== 'number' && type !== 'boolean' && type !== 'enum') return null
  const options = type === 'enum' && Array.isArray(node.options) ? node.options.filter((item): item is string => typeof item === 'string') : undefined
  const fallback = field.hasDefault ? (field.defaultValue ?? null) : null
  return { key: field.key, type, ...meta, ...(options ? { options } : {}), value: present ? value : fallback }
}

function settingFields(manifest: PluginManifest, doc: Record<string, unknown>): PluginSettingField[] {
  if (!manifest.settings) return []
  const compiled = compileObjectSchema(manifest.settings, { path: 'settings', mode: 'settings' })
  if (!compiled.schema) return []
  const rawFields = isRecord(manifest.settings) && isRecord(manifest.settings.fields) ? manifest.settings.fields : {}
  const described = new Map(compiled.fields.map((field) => [field.name, field]))
  const fields: PluginSettingField[] = []
  for (const field of compiled.settingsFields) {
    const node = rawFields[field.key]
    if (!isRecord(node)) continue
    const describedField = oneSetting(field, node, doc, described.get(field.key)?.children ?? [])
    if (describedField) fields.push(describedField)
  }
  return fields
}

function stringValues(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const item of value) stringValues(item, out)
  else if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      out.push(key)
      stringValues(item, out)
    }
  }
  return out
}

/** A head link that reads a setting must name a declared origin, a site path, or this site. */
function headSettingIssues(manifest: PluginManifest, saved: Record<string, unknown>, siteOrigin: string | null): FieldIssue[] {
  const declared = cspOriginList(manifest.csp)
  const issues: FieldIssue[] = []
  const seen = new Set<string>()
  const head = Array.isArray(manifest.head) ? manifest.head : []
  for (const entry of head) {
    if (!entry || entry.tag !== 'link' || typeof entry.href !== 'string') continue
    const name = headSettingName(entry.href)
    if (!name || seen.has(name)) continue
    seen.add(name)
    const value = saved[name]
    if (typeof value !== 'string' || value.length === 0) continue
    if (headLinkAllowed(value, declared, siteOrigin)) continue
    issues.push({ path: name, message: 'List this address in the plugin allowed origins, or use a site path.' })
  }
  return issues
}

/** Drop a submitted secret from a validation message. Field names stay when they are short. */
function scrubIssues(fields: FieldIssue[], submitted: unknown): FieldIssue[] {
  const needles = stringValues(submitted).filter((item) => item.length >= 12)
  return fields.map((field) => {
    const message = needles.some((item) => field.message.includes(item)) ? 'This value is not allowed.' : field.message
    const path = needles.some((item) => field.path.includes(item)) ? 'settings' : field.path
    return { path, message }
  })
}

/** Plugin code: install, approve or reject a proposal, turn on or off, uninstall, remove data. Admin only. */
function requireInstaller(actor: ActingAs): void {
  if (!can(actor, 'plugin.install')) throw forbidden()
}

/** A plugin's settings and site CSS. Editor and up, the same tier as page types. */
function requireConfigurer(actor: ActingAs): void {
  if (!can(actor, 'plugin.configure')) throw forbidden()
}

function blockLabelMap(rows: readonly PluginRow[]): Map<string, string> {
  const labels = new Map<string, string>()
  for (const row of rows) {
    for (const block of asManifest(row).blocks ?? []) {
      labels.set(`${row.pluginId}/${block.type}`, block.label || block.type)
    }
  }
  return labels
}

function scriptFilesOf(pluginId: string, scripts: readonly string[], sizes: Map<string, number> | undefined): PluginScriptFile[] {
  return scripts.map((path) => ({ path, url: pluginScriptSrc(pluginId, path), size: sizes?.get(path) ?? 0 }))
}

export function listPlugins(ctx: ServiceCtx, actor: ActingAs): { plugins: PluginListItem[]; proposals: PluginProposalItem[]; leftovers: { pluginId: string }[] } {
  requireConfigurer(actor)
  const installer = can(actor, 'plugin.install')
  const rows = ctx.db.select().from(plugins).where(eq(plugins.siteId, ctx.siteId)).all()
  rows.sort((a, b) => a.name.localeCompare(b.name) || a.pluginId.localeCompare(b.pluginId))
  const saved = ctx.db.select().from(pluginSettings).where(eq(pluginSettings.siteId, ctx.siteId)).all()
  const docs = new Map(saved.map((row) => [row.pluginId, isRecord(row.doc) ? row.doc : {}]))
  const sheets = new Map(saved.map((row) => [row.pluginId, row.css ?? '']))
  const installed = new Set(rows.map((row) => row.pluginId))
  const usageByPlugin = listPluginUsage(ctx.db, ctx.siteId, rows.map((row) => row.pluginId), blockLabelMap(rows))
  const fileSizes = listPluginScriptSizes(ctx.db, ctx.siteId)
  const proposals = ctx.db
    .select()
    .from(pluginProposals)
    .where(and(eq(pluginProposals.siteId, ctx.siteId), eq(pluginProposals.status, 'pending')))
    .all()
  proposals.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
  const leftovers = saved
    .filter((row) => !installed.has(row.pluginId))
    .map((row) => ({ pluginId: row.pluginId }))
    .sort((a, b) => a.pluginId.localeCompare(b.pluginId))
  return {
    plugins: rows.map((row) => {
      const manifest = asManifest(row)
      const scripts = manifest.scripts ?? []
      return {
        id: row.id,
        pluginId: row.pluginId,
        name: row.name,
        ...(manifest.description ? { description: manifest.description } : {}),
        version: row.version,
        trust: trustLabel(row.trust),
        permissions: row.permissionsJson,
        origins: originsOf(row),
        scripts,
        scriptFiles: scriptFilesOf(row.pluginId, scripts, fileSizes.get(row.pluginId)),
        status: row.status,
        settings: settingFields(manifest, docs.get(row.pluginId) ?? {}),
        endpoints: manifest.endpoints ?? [],
        blockTypes: manifest.blocks.map((block) => `${row.pluginId}/${block.type}`),
        slot: chromeSlot(manifest.slot),
        css: sheets.get(row.pluginId) ?? '',
        usage: usageByPlugin.get(row.pluginId) ?? { pageCount: 0, sitePartCount: 0, pages: [], siteParts: [] },
      }
    }),
    // Proposals and left-behind data are install decisions: admin only.
    proposals: (installer ? proposals : []).map((row) => ({
      id: row.id,
      agentLabel: row.agentLabel,
      pluginId: row.pluginId,
      version: row.version,
      trust: proposalTrust(row),
      reason: row.reason,
    })),
    leftovers: installer ? leftovers : [],
  }
}

async function turnOn(ctx: ServiceCtx, actor: ActingAs, row: PluginRow, action: 'plugin.enabled' | 'plugin.approved') {
  const manifest = asManifest(row)
  inTx(ctx, () => {
    ctx.db.update(plugins).set({ status: 'enabled', statusMessage: null, updatedAt: iso(ctx) }).where(eq(plugins.id, row.id)).run()
    audit(ctx, actor, action, { type: 'plugin', id: row.id }, { pluginId: row.pluginId, version: row.version })
  })
  const registry = await applyPluginRegistry(ctx)
  assertLoaded(registry, manifest)
  // An approved plugin is switching on for the first time: allow its sections on every page type, as a normal install does.
  const pageTypes = action === 'plugin.approved' ? allowPluginBlocksOnPageTypes(ctx, actor, manifest.blocks.map((block) => `${row.pluginId}/${block.type}`)) : undefined
  const pageIds = queuePluginRebuild(ctx, actor)
  return { status: 'enabled' as const, id: row.id, pluginId: row.pluginId, version: row.version, pageIds, ...(pageTypes ? { pageTypes } : {}) }
}

export async function enablePlugin(ctx: ServiceCtx, actor: ActingAs, id: string) {
  requireInstaller(actor)
  const row = requirePlugin(ctx, id)
  if (row.status === 'enabled') throw new AppError('invalid_state', 'This plugin is already on.')
  // A plugin waiting for an owner stays operator-only. A disabled plugin that asks for addresses can be
  // turned back on by an admin when the site lets the installer confirm those addresses.
  if (row.status === 'pending_owner' && !actor.isOperator) throw forbidden()
  if (originsOf(row).length > 0 && !actor.isOperator && !adminConfirmsPluginOrigins(ctx)) throw forbidden()
  return turnOn(ctx, actor, row, 'plugin.enabled')
}

export async function disablePlugin(ctx: ServiceCtx, actor: ActingAs, id: string) {
  requireInstaller(actor)
  const row = requirePlugin(ctx, id)
  if (row.status === 'disabled') throw new AppError('invalid_state', 'This plugin is already off.')
  inTx(ctx, () => {
    ctx.db.update(plugins).set({ status: 'disabled', statusMessage: null, updatedAt: iso(ctx) }).where(eq(plugins.id, row.id)).run()
    audit(ctx, actor, 'plugin.disabled', { type: 'plugin', id: row.id }, { pluginId: row.pluginId, version: row.version })
  })
  await applyPluginRegistry(ctx)
  const pageIds = queuePluginRebuild(ctx, actor)
  return { status: 'disabled' as const, id: row.id, pluginId: row.pluginId, pageIds }
}

/**
 * Shallow merge. Keys left out stay. null clears a known key, and a default fills it again afterwards.
 * A list or object sent for a key replaces that value. Unknown keys fail.
 */
function mergePluginSettings(previous: unknown, incoming: unknown, compiled: CompiledSchema): { ok: true; doc: Record<string, unknown> } | { ok: false; issues: FieldIssue[] } {
  if (!compiled.schema) return { ok: false, issues: [{ path: 'settings', message: 'This plugin has no settings.' }] }
  if (!isRecord(incoming)) return { ok: false, issues: [{ path: 'settings', message: 'Settings must be an object.' }] }
  const schema = compiled.schema
  const prev = isRecord(previous) ? previous : {}
  const known = new Map(compiled.settingsFields.map((field) => [field.key, field]))
  const merged: Record<string, unknown> = {}
  for (const field of compiled.settingsFields) {
    if (!Object.prototype.hasOwnProperty.call(prev, field.key)) continue
    const parsed = field.schema.safeParse(prev[field.key])
    if (parsed.success) merged[field.key] = parsed.data
  }
  const issues: FieldIssue[] = []
  for (const key of Object.keys(incoming)) {
    if (!known.has(key)) {
      issues.push({ path: key, message: 'This plugin has no setting by that name.' })
      continue
    }
    if (incoming[key] === null) {
      delete merged[key]
      continue
    }
    if (incoming[key] === undefined) continue
    merged[key] = incoming[key]
  }
  if (issues.length) return { ok: false, issues }
  const parsed = schema.safeParse(merged)
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error) }
  const saved: Record<string, unknown> = isRecord(parsed.data) ? { ...parsed.data } : {}
  for (const field of compiled.settingsFields) {
    if (!Object.prototype.hasOwnProperty.call(saved, field.key) && field.hasDefault) saved[field.key] = field.defaultValue
  }
  return { ok: true, doc: saved }
}

export async function uninstallPlugin(ctx: ServiceCtx, actor: ActingAs, id: string) {
  requireInstaller(actor)
  const row = requirePlugin(ctx, id)
  inTx(ctx, () => {
    ctx.db.delete(pluginFiles).where(and(eq(pluginFiles.siteId, ctx.siteId), eq(pluginFiles.pluginId, row.pluginId))).run()
    ctx.db.delete(plugins).where(eq(plugins.id, row.id)).run()
    audit(ctx, actor, 'plugin.uninstalled', { type: 'plugin', id: row.id }, { pluginId: row.pluginId, version: row.version })
  })
  await applyPluginRegistry(ctx)
  const pageIds = queuePluginRebuild(ctx, actor)
  return { pluginId: row.pluginId, pageIds }
}

export async function savePluginSettings(ctx: ServiceCtx, actor: ActingAs, id: string, doc: unknown, confirmOrigins = false) {
  requireConfigurer(actor)
  const row = requirePlugin(ctx, id)
  const manifest = asManifest(row)
  if (!manifest.settings) throw new AppError('validation_failed', 'This plugin has no settings.', [{ path: 'settings', message: 'This plugin has no settings.' }])
  const compiled = compileObjectSchema(manifest.settings, { path: 'settings', mode: 'settings' })
  if (!compiled.schema) throw new AppError('validation_failed', 'This plugin has no settings.', [{ path: 'settings', message: 'This plugin has no settings.' }])
  const existingDoc = ctx.db
    .select()
    .from(pluginSettings)
    .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, row.pluginId)))
    .get()
  const previous = isRecord(existingDoc?.doc) ? existingDoc.doc : {}
  const merged = mergePluginSettings(previous, doc, compiled)
  if (!merged.ok) {
    const fields = scrubIssues(merged.issues, doc)
    throw new AppError('validation_failed', fields[0]?.message ?? 'These settings were rejected.', fields)
  }
  const saved = merged.doc
  const headIssues = scrubIssues(headSettingIssues(manifest, saved, publicOriginOf(ctx)), doc)
  if (headIssues.length) throw new AppError('validation_failed', headIssues[0]?.message ?? 'These settings were rejected.', headIssues)
  const reviewed = reviewEndpointSave({
    manifest,
    previous,
    next: saved,
    siteOrigin: publicOriginOf(ctx),
    actor,
    confirmsOrigins: adminConfirmsPluginOrigins(ctx),
    confirmOrigins,
  })
  if ('status' in reviewed) return { status: 'needs_origin_confirm' as const, pluginId: row.pluginId, origins: reviewed.origins }
  const stored = reviewed.doc
  inTx(ctx, () => {
    const existing = ctx.db
      .select()
      .from(pluginSettings)
      .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, row.pluginId)))
      .get()
    if (existing) {
      ctx.db
        .update(pluginSettings)
        .set({ doc: stored, updatedAt: iso(ctx), updatedBy: actor.id })
        .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, row.pluginId)))
        .run()
    } else {
      ctx.db.insert(pluginSettings).values({ siteId: ctx.siteId, pluginId: row.pluginId, doc: stored, updatedAt: iso(ctx), updatedBy: actor.id }).run()
    }
    audit(ctx, actor, 'plugin.settings', { type: 'plugin', id: row.id }, { pluginId: row.pluginId, ...(reviewed.origins.length ? { origins: reviewed.origins } : {}) })
  })
  await applyPluginRegistry(ctx)
  const pageIds = queuePluginRebuild(ctx, actor)
  return { pluginId: row.pluginId, pageIds }
}

/** Check a reply the caller fetched. Does not fetch, and does not decide a permission. */
export function checkPluginEndpointReply(ctx: ServiceCtx, pluginId: string, name: string, body: unknown): { ok: true } | { ok: false; issues: FieldIssue[] } {
  const row = requirePlugin(ctx, pluginId)
  const endpoint = (asManifest(row).endpoints ?? []).find((item) => item.name === name)
  if (!endpoint) throw new AppError('validation_failed', 'This plugin has no backend by that name.', [{ path: 'name', message: 'This plugin has no backend by that name.' }])
  return checkEndpointReply(endpoint, body)
}

/**
 * The site's own CSS for a plugin's blocks (Spencer, 2 Dec 2026 08:48: plugins have settings and CSS that editors
 * change). It is checked like any custom CSS and scoped to each of the plugin's blocks when a page is rendered, after
 * the package's own CSS. Blank clears it. Saving re-renders the live pages that use the plugin, as settings do.
 */
export async function savePluginCss(ctx: ServiceCtx, actor: ActingAs, id: string, css: string) {
  requireConfigurer(actor)
  const row = requirePlugin(ctx, id)
  const manifest = asManifest(row)
  const text = typeof css === 'string' ? css.trim() : ''
  if (text && (manifest.slot === 'header' || manifest.slot === 'footer')) {
    try {
      const emitted = sanitizeCss(text, { scope: 'chrome', chromePluginId: manifest.id, mode: 'emit' })
      const own = getPluginChromeRuntime(manifest.id, ctx.siteId)?.css ?? ''
      const ownBytes = own ? Buffer.byteLength(sanitizeCss(own, { scope: 'chrome', chromePluginId: manifest.id, mode: 'emit' }), 'utf8') : 0
      if (ownBytes + Buffer.byteLength(emitted, 'utf8') > PLUGIN_CSS_PAGE_MAX_BYTES) {
        throw new CssRejected(1, 1, `This plugin's CSS and the package's own are over the ${PLUGIN_CSS_PAGE_MAX_BYTES.toLocaleString('en-GB')} byte limit.`)
      }
    } catch (error) {
      if (error instanceof CssRejected) {
        const message = cssIssueMessage(error)
        throw new AppError('validation_failed', message, [{ path: 'css', message }])
      }
      throw error
    }
  }
  if (text) {
    for (const block of manifest.blocks) {
      const storedType = `${row.pluginId}/${block.type}`
      try {
        const emitted = sanitizeCss(text, { scope: 'plugin', pluginType: storedType, mode: 'emit' })
        const own = getPluginRuntime(storedType, ctx.siteId)?.css ?? ''
        const ownBytes = own ? Buffer.byteLength(sanitizeCss(own, { scope: 'plugin', pluginType: storedType, mode: 'emit' }), 'utf8') : 0
        if (ownBytes + Buffer.byteLength(emitted, 'utf8') > PLUGIN_CSS_PAGE_MAX_BYTES) {
          throw new CssRejected(1, 1, `This plugin's CSS and the package's own are over the ${PLUGIN_CSS_PAGE_MAX_BYTES.toLocaleString('en-GB')} byte limit.`)
        }
      } catch (error) {
        if (error instanceof CssRejected) {
          const message = cssIssueMessage(error)
          throw new AppError('validation_failed', message, [{ path: 'css', message }])
        }
        throw error
      }
    }
  }
  inTx(ctx, () => {
    const existing = ctx.db
      .select()
      .from(pluginSettings)
      .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, row.pluginId)))
      .get()
    if (existing) {
      ctx.db
        .update(pluginSettings)
        .set({ css: text || null, updatedAt: iso(ctx), updatedBy: actor.id })
        .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, row.pluginId)))
        .run()
    } else if (text) {
      ctx.db.insert(pluginSettings).values({ siteId: ctx.siteId, pluginId: row.pluginId, doc: {}, css: text, updatedAt: iso(ctx), updatedBy: actor.id }).run()
    }
    audit(ctx, actor, 'plugin.css', { type: 'plugin', id: row.id }, { pluginId: row.pluginId, bytes: Buffer.byteLength(text, 'utf8') })
  })
  await applyPluginRegistry(ctx)
  const pageIds = queuePluginRebuild(ctx, actor)
  return { pluginId: row.pluginId, css: text, pageIds }
}

export function removePluginData(ctx: ServiceCtx, actor: ActingAs, id: string, confirm: string) {
  requireInstaller(actor)
  if (confirm !== CONFIRM_PHRASE) {
    throw new AppError('validation_failed', 'Type the confirm phrase to remove plugin data.', [{ path: 'confirm', message: 'Type the confirm phrase to remove plugin data.' }])
  }
  const row = findPlugin(ctx, id)
  const pluginId = row?.pluginId ?? id
  const settings = ctx.db
    .select()
    .from(pluginSettings)
    .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, pluginId)))
    .get()
  if (!settings) throw notFound('Plugin data')
  const doc = settings.doc
  inTx(ctx, () => {
    ctx.db.delete(pluginSettings).where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, pluginId))).run()
    // The audit row is the copy of this small document. Do not enqueue a database backup.
    audit(ctx, actor, 'plugin.data_removed', { type: 'plugin', id: pluginId }, { pluginId, doc })
  })
  return { pluginId }
}

async function approveInstalled(ctx: ServiceCtx, actor: ActingAs, id: string) {
  if (!can(actor, 'plugin.approve')) throw forbidden()
  const row = requirePlugin(ctx, id)
  if (row.status !== 'pending_owner') throw new AppError('invalid_state', 'This plugin is not waiting for an owner.')
  return turnOn(ctx, actor, row, 'plugin.approved')
}

async function approveProposal(ctx: ServiceCtx, actor: ActingAs, id: string): Promise<InstallResult> {
  requireInstaller(actor)
  const row = ctx.db.select().from(pluginProposals).where(and(eq(pluginProposals.siteId, ctx.siteId), eq(pluginProposals.id, id))).get()
  if (!row) throw notFound('That proposal')
  if (row.status !== 'pending') throw new AppError('invalid_state', 'This proposal is not waiting for a decision.')
  const archive = bytesOf(row.archive)
  if (!archive) throw new AppError('validation_failed', 'This proposal has no archive.', [{ path: 'archive', message: 'This proposal has no archive.' }])
  // Approve is the person's confirm for scripts. Origins are confirmed here only when the site lets the installer do that.
  const confirmOrigins = adminConfirmsPluginOrigins(ctx) && !actor.isOperator
  const result = await installPluginArchive(ctx, actor, archive, bytesOf(row.signature), {
    trustScripts: true,
    ...(confirmOrigins ? { confirmOrigins: true } : {}),
  })
  if (result.status === 'needs_trust' || result.status === 'needs_origin_confirm') return result
  ctx.db
    .update(pluginProposals)
    .set({ status: 'approved', decidedBy: actor.id, decidedAt: iso(ctx) })
    .where(eq(pluginProposals.id, row.id))
    .run()
  audit(ctx, actor, 'plugin.approved', { type: 'plugin_proposal', id: row.id }, { pluginId: row.pluginId, version: row.version, via: 'proposal', installStatus: result.status })
  return result
}

export async function approvePlugin(ctx: ServiceCtx, actor: ActingAs, id: string) {
  if (hasPrefix(id, 'pluginProposal')) return approveProposal(ctx, actor, id)
  return approveInstalled(ctx, actor, id)
}

export function rejectPluginProposal(ctx: ServiceCtx, actor: ActingAs, id: string) {
  requireInstaller(actor)
  const row = ctx.db.select().from(pluginProposals).where(and(eq(pluginProposals.siteId, ctx.siteId), eq(pluginProposals.id, id))).get()
  if (!row) throw notFound('That proposal')
  if (row.status !== 'pending') throw new AppError('invalid_state', 'This proposal is not waiting for a decision.')
  ctx.db
    .update(pluginProposals)
    .set({ status: 'rejected', decidedBy: actor.id, decidedAt: iso(ctx) })
    .where(eq(pluginProposals.id, row.id))
    .run()
  audit(ctx, actor, 'plugin.proposal_rejected', { type: 'plugin_proposal', id: row.id }, { pluginId: row.pluginId, version: row.version })
  return { id: row.id, status: 'rejected' as const }
}
