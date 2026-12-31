import { reactive, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { savePluginDraft, type EndpointHold } from './plugin-settings-save'
import { draftValue, type PluginDraftValue } from './plugin-settings-draft'
import {
  addPluginAction,
  installFromRepoAction,
  issuesFrom,
  loadChoicesAction,
  onChoiceAction,
} from './plugin-install'
import type {
  PluginsCatalogueItem,
  PluginsInstallFlags,
  PluginsInstallHold,
  PluginsIssue,
  PluginsProposal,
  PluginsRow,
  PluginsState,
} from '../types/plugins'

export type {
  PluginBlockUsage,
  PluginPageUsage,
  PluginScriptFile,
  PluginSitePartUsage,
  PluginUsage,
  PluginsCatalogueItem,
  PluginsInstallFlags,
  PluginsInstallHold,
  PluginsIssue,
  PluginsOrigin,
  PluginsProposal,
  PluginsRow,
  PluginsSetting,
  PluginsSettingItem,
} from '../types/plugins'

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
  if (hold.source === 'repo' && hold.repoItem) await installFromRepoAction(state, () => loadList(state), hold.repoItem, flags)
  else await addPluginAction(state, () => loadList(state), flags)
}

async function confirmOrigins(state: PluginsState) {
  const hold = state.originHold.value
  if (!hold) return
  if (hold.source === 'repo' && hold.repoItem) await installFromRepoAction(state, () => loadList(state), hold.repoItem, { confirmOrigins: true })
  else await addPluginAction(state, () => loadList(state), { confirmOrigins: true })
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
  const reload = () => loadList(state)
  return {
    ...state,
    load: reload,
    loadCatalogue: () => loadCatalogue(state),
    loadChoices: () => loadChoicesAction(state),
    installFromRepo: (item: PluginsCatalogueItem, flags?: PluginsInstallFlags) => installFromRepoAction(state, reload, item, flags),
    onChoice: (event: Event) => onChoiceAction(state, event),
    addPlugin: (flags?: PluginsInstallFlags) => addPluginAction(state, reload, flags),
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
