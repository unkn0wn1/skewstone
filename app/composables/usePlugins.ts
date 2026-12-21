import { reactive, ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { apiBase } from '../utils/site-scope'
import type { SettingsPayload } from '../utils/settings'
import type { PluginEndpoint } from '../../shared/plugins/endpoint'
import { savePluginDraft, type EndpointHold } from './plugin-settings-save'
import { draftValue, type PluginDraftValue } from './plugin-settings-draft'

export interface PluginsOrigin {
  directive: string
  origin: string
}

export interface PluginsSettingItem {
  key: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'image' | 'link'
  options?: string[]
}

export interface PluginsSetting {
  key: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'endpoint' | 'image' | 'link' | 'list'
  endpoint?: string
  options?: string[]
  max?: number
  item?: PluginsSettingItem[]
  value: unknown
}

export interface PluginsRow {
  id: string
  pluginId: string
  name: string
  version: string
  trust: string
  permissions: string[]
  origins: PluginsOrigin[]
  scripts: string[]
  status: 'enabled' | 'disabled' | 'pending_owner'
  settings: PluginsSetting[]
  endpoints?: PluginEndpoint[]
  blockTypes: string[]
  /** section, header or footer. Absent on a reply from before chrome plugins. */
  slot?: 'section' | 'header' | 'footer'
  css: string
}

export interface PluginsProposal {
  id: string
  agentLabel: string
  pluginId: string
  version: string
  trust: string
  reason: string
}

export interface PluginsCatalogueItem {
  id: string
  version: string
  contentHash: string
  core: string
  compatible: boolean
  keyId: string
}

export interface PluginsIssue {
  path: string
  message: string
}

export interface PluginsInstallHold {
  source: 'file' | 'repo'
  repoItem?: PluginsCatalogueItem
  origins: PluginsOrigin[]
  scripts: string[]
  needsOriginConfirm: boolean
}

interface PluginsInstallFlags {
  trustScripts?: boolean
  confirmOrigins?: boolean
}

interface PluginsState {
  loading: Ref<boolean>
  busy: Ref<boolean>
  loadError: Ref<string>
  notice: Ref<string>
  formErrors: Ref<PluginsIssue[]>
  cardErrors: Ref<Record<string, PluginsIssue[]>>
  plugins: Ref<PluginsRow[]>
  proposals: Ref<PluginsProposal[]>
  leftovers: Ref<{ pluginId: string }[]>
  catalogue: Ref<PluginsCatalogueItem[]>
  catalogueLoading: Ref<boolean>
  catalogueErrors: Ref<PluginsIssue[]>
  installErrors: Ref<PluginsIssue[]>
  drafts: Record<string, Record<string, PluginDraftValue>>
  cssDrafts: Record<string, string>
  confirmPhrase: Record<string, string>
  archiveFile: Ref<File | null>
  signatureFile: Ref<File | null>
  formKey: Ref<number>
  adminConfirmsOrigins: Ref<boolean>
  choiceSaving: Ref<boolean>
  trustHold: Ref<PluginsInstallHold | null>
  originHold: Ref<PluginsInstallHold | null>
  endpointHold: Ref<EndpointHold | null>
}

function issuesFrom(err: unknown): PluginsIssue[] {
  if (!(err instanceof ApiError)) return [{ path: '(error)', message: 'Something went wrong.' }]
  const fields = err.details.fields
  if (!Array.isArray(fields)) return [{ path: '(error)', message: err.message }]
  const parsed = fields.filter((item): item is PluginsIssue => {
    if (!item || typeof item !== 'object') return false
    const row = item as { path?: unknown; message?: unknown }
    return typeof row.path === 'string' && typeof row.message === 'string'
  })
  return parsed.length ? parsed : [{ path: '(error)', message: err.message }]
}

function fillDrafts(state: PluginsState, rows: PluginsRow[]) {
  for (const key of Object.keys(state.drafts)) delete state.drafts[key]
  for (const key of Object.keys(state.cssDrafts)) delete state.cssDrafts[key]
  for (const plugin of rows) {
    const draft: Record<string, PluginDraftValue> = {}
    for (const field of plugin.settings) draft[field.key] = draftValue(field)
    state.drafts[plugin.id] = draft
    state.cssDrafts[plugin.id] = plugin.css ?? ''
  }
}

function asOrigins(value: unknown): PluginsOrigin[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as { directive?: unknown; origin?: unknown }
    return typeof row.directive === 'string' && typeof row.origin === 'string' ? [{ directive: row.directive, origin: row.origin }] : []
  })
}

function asScripts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** True when the install is waiting for a confirm and the chosen file should stay. */
function applyInstallResult(state: PluginsState, data: Record<string, unknown>, source: 'file' | 'repo', repoItem?: PluginsCatalogueItem): boolean {
  const hold = { source, repoItem, origins: asOrigins(data.origins), scripts: asScripts(data.scripts), needsOriginConfirm: data.needsOriginConfirm === true }
  if (data.status === 'needs_trust') {
    state.trustHold.value = hold
    state.originHold.value = null
    state.notice.value = ''
    return true
  }
  if (data.status === 'needs_origin_confirm') {
    state.originHold.value = hold
    state.trustHold.value = null
    state.notice.value = ''
    return true
  }
  state.trustHold.value = null
  state.originHold.value = null
  const installed = data.status === 'needs_owner' ? 'Installed. An owner has to approve this plugin before it can load those addresses.' : 'Installed and turned on.'
  const warnings = Array.isArray(data.warnings)
    ? data.warnings.flatMap((item) => (item && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string' ? [(item as { message: string }).message] : []))
    : []
  state.notice.value = warnings.length ? `${installed} ${warnings.join(' ')}` : installed
  return false
}

function textValue(state: PluginsState, id: string, key: string): string {
  const value = state.drafts[id]?.[key]
  return typeof value === 'string' ? value : ''
}

function checked(state: PluginsState, id: string, key: string): boolean {
  return state.drafts[id]?.[key] === true
}

async function loadList(state: PluginsState) {
  state.loading.value = true
  state.loadError.value = ''
  try {
    const data = await api<{ plugins: PluginsRow[]; proposals: PluginsProposal[]; leftovers: { pluginId: string }[] }>('/plugins')
    state.plugins.value = data.plugins
    state.proposals.value = data.proposals
    state.leftovers.value = data.leftovers
    fillDrafts(state, data.plugins)
  } catch (err) {
    state.loadError.value = err instanceof ApiError ? err.message : 'Could not load plugins.'
  } finally {
    state.loading.value = false
  }
}

async function loadCatalogue(state: PluginsState) {
  state.catalogueLoading.value = true
  state.catalogueErrors.value = []
  try {
    const data = await api<{ repo: string; plugins: PluginsCatalogueItem[] }>('/plugins/repository')
    state.catalogue.value = data.plugins
  } catch (err) {
    state.catalogue.value = []
    state.catalogueErrors.value = issuesFrom(err)
  } finally {
    state.catalogueLoading.value = false
  }
}

async function installFromRepo(state: PluginsState, item: PluginsCatalogueItem, flags: PluginsInstallFlags = {}) {
  state.installErrors.value = []
  state.notice.value = ''
  state.busy.value = true
  try {
    const res = await api<Record<string, unknown>>('/plugins/repository/install', {
      method: 'POST',
      body: { id: item.id, version: item.version, ...(flags.trustScripts ? { trustScripts: true } : {}), ...(flags.confirmOrigins ? { confirmOrigins: true } : {}) },
    })
    applyInstallResult(state, res, 'repo', item)
    await loadList(state)
  } catch (err) {
    state.installErrors.value = issuesFrom(err)
  } finally {
    state.busy.value = false
  }
}

async function loadChoices(state: PluginsState) {
  try {
    const data = await api<SettingsPayload>('/settings')
    state.adminConfirmsOrigins.value = data.settings.choices?.plugins?.adminConfirmsOrigins !== false
  } catch (err) {
    state.loadError.value = err instanceof ApiError ? err.message : 'Could not load settings.'
  }
}

async function onChoice(state: PluginsState, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  const next = target.checked
  const previous = state.adminConfirmsOrigins.value
  state.adminConfirmsOrigins.value = next
  state.choiceSaving.value = true
  state.notice.value = ''
  try {
    await api('/settings', { method: 'PATCH', body: { choices: { plugins: { adminConfirmsOrigins: next } } } })
    state.notice.value = 'Saved.'
  } catch (err) {
    state.adminConfirmsOrigins.value = previous
    state.formErrors.value = issuesFrom(err)
  } finally {
    state.choiceSaving.value = false
  }
}

async function addPlugin(state: PluginsState, flags: PluginsInstallFlags = {}) {
  state.formErrors.value = []
  state.notice.value = ''
  const archive = state.archiveFile.value
  if (!archive) {
    state.formErrors.value = [{ path: 'archive', message: 'Choose a .tar.gz file.' }]
    return
  }
  state.busy.value = true
  try {
    const form = new FormData()
    form.append('archive', archive)
    const signature = state.signatureFile.value
    if (signature) form.append('signature', signature)
    if (flags.trustScripts) form.append('trustScripts', 'true')
    if (flags.confirmOrigins) form.append('confirmOrigins', 'true')
    const res = await fetch(`${apiBase('/plugins')}/plugins`, { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' }, body: form })
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      const err = (data.error ?? {}) as Record<string, unknown>
      throw new ApiError(res.status, typeof err.code === 'string' ? err.code : 'internal', typeof err.message === 'string' ? err.message : 'The plugin was rejected.', err)
    }
    if (!applyInstallResult(state, data, 'file')) {
      state.archiveFile.value = null
      state.signatureFile.value = null
      state.formKey.value += 1
    }
    await loadList(state)
  } catch (err) {
    state.formErrors.value = issuesFrom(err)
  } finally {
    state.busy.value = false
  }
}

async function saveCard(state: PluginsState, errorKey: string, task: () => Promise<void>, done: string) {
  state.cardErrors.value = { ...state.cardErrors.value, [errorKey]: [] }
  state.notice.value = ''
  state.busy.value = true
  try {
    await task()
    state.notice.value = done
    await loadList(state)
  } catch (err) {
    state.cardErrors.value = { ...state.cardErrors.value, [errorKey]: issuesFrom(err) }
  } finally {
    state.busy.value = false
  }
}

async function runAction(state: PluginsState, id: string, action: 'enable' | 'disable' | 'approve' | 'reject' | 'uninstall') {
  const method = action === 'uninstall' ? 'DELETE' : 'POST'
  await saveCard(state, id, () => api(`/plugins/${id}/${action === 'uninstall' ? '' : action}`.replace(/\/$/, ''), { method }), 'Saved.')
}

async function saveSettings(state: PluginsState, plugin: PluginsRow, confirmOrigins = false) {
  await savePluginDraft({
    plugin,
    confirmOrigins,
    draft: state.drafts[plugin.id],
    setErrors: (issues) => { state.cardErrors.value = { ...state.cardErrors.value, [plugin.id]: issues } },
    setNotice: (text) => { state.notice.value = text },
    setBusy: (busy) => { state.busy.value = busy },
    setHold: (hold) => { state.endpointHold.value = hold },
    reload: () => loadList(state),
  })
}

async function saveCss(state: PluginsState, plugin: PluginsRow) {
  await saveCard(state, plugin.id, () => api(`/plugins/${plugin.id}/css`, { method: 'PUT', body: { css: state.cssDrafts[plugin.id] ?? '' } }), 'Plugin CSS saved.')
}

async function removeData(state: PluginsState, pluginId: string, errorKey: string) {
  await saveCard(state, errorKey, async () => {
    await api(`/plugins/${pluginId}/remove-data`, { method: 'POST', body: { confirm: state.confirmPhrase[pluginId] ?? '' } })
    state.confirmPhrase[pluginId] = ''
  }, 'Plugin data removed. The activity log keeps a copy.')
}

async function confirmTrust(state: PluginsState) {
  const hold = state.trustHold.value
  if (!hold) return
  const flags = { trustScripts: true, confirmOrigins: hold.needsOriginConfirm }
  if (hold.source === 'repo' && hold.repoItem) await installFromRepo(state, hold.repoItem, flags)
  else await addPlugin(state, flags)
}

async function confirmOrigins(state: PluginsState) {
  const hold = state.originHold.value
  if (!hold) return
  if (hold.source === 'repo' && hold.repoItem) await installFromRepo(state, hold.repoItem, { confirmOrigins: true })
  else await addPlugin(state, { confirmOrigins: true })
}

function createPluginsState(): PluginsState {
  return {
    loading: ref(true),
    busy: ref(false),
    loadError: ref(''),
    notice: ref(''),
    formErrors: ref<PluginsIssue[]>([]),
    cardErrors: ref<Record<string, PluginsIssue[]>>({}),
    plugins: ref<PluginsRow[]>([]),
    proposals: ref<PluginsProposal[]>([]),
    leftovers: ref<{ pluginId: string }[]>([]),
    catalogue: ref<PluginsCatalogueItem[]>([]),
    catalogueLoading: ref(false),
    catalogueErrors: ref<PluginsIssue[]>([]),
    installErrors: ref<PluginsIssue[]>([]),
    drafts: reactive<Record<string, Record<string, PluginDraftValue>>>({}),
    cssDrafts: reactive<Record<string, string>>({}),
    confirmPhrase: reactive<Record<string, string>>({}),
    archiveFile: ref<File | null>(null),
    signatureFile: ref<File | null>(null),
    formKey: ref(0),
    adminConfirmsOrigins: ref(true),
    choiceSaving: ref(false),
    trustHold: ref<PluginsInstallHold | null>(null),
    originHold: ref<PluginsInstallHold | null>(null),
    endpointHold: ref<EndpointHold | null>(null),
  }
}

export function usePlugins() {
  const state = createPluginsState()
  return {
    ...state,
    load: () => loadList(state),
    loadCatalogue: () => loadCatalogue(state),
    loadChoices: () => loadChoices(state),
    installFromRepo: (item: PluginsCatalogueItem, flags?: PluginsInstallFlags) => installFromRepo(state, item, flags),
    onChoice: (event: Event) => onChoice(state, event),
    addPlugin: (flags?: PluginsInstallFlags) => addPlugin(state, flags),
    run: (id: string, action: 'enable' | 'disable' | 'approve' | 'reject' | 'uninstall') => runAction(state, id, action),
    textValue: (id: string, key: string) => textValue(state, id, key),
    checked: (id: string, key: string) => checked(state, id, key),
    saveSettings: (plugin: PluginsRow, confirmOrigins = false) => saveSettings(state, plugin, confirmOrigins),
    saveCss: (plugin: PluginsRow) => saveCss(state, plugin),
    removeData: (pluginId: string, errorKey: string) => removeData(state, pluginId, errorKey),
    confirmTrust: () => confirmTrust(state),
    confirmOrigins: () => confirmOrigins(state),
  }
}
