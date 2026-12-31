import type { Ref } from 'vue'
import type { PluginEndpoint } from '../../shared/plugins/endpoint'
import type { PluginDraftValue } from '../composables/plugin-settings-draft'
import type { EndpointHold } from '../composables/plugin-settings-save'

export interface PluginsOrigin {
  directive: string
  origin: string
}

export interface PluginsSettingItem {
  key: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'image' | 'link'
  label?: string
  help?: string
  options?: string[]
}

export interface PluginsSetting {
  key: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'endpoint' | 'image' | 'link' | 'list'
  label?: string
  help?: string
  endpoint?: string
  options?: string[]
  max?: number
  item?: PluginsSettingItem[]
  value: unknown
}

export interface PluginBlockUsage {
  type: string
  label: string
  count: number
}

export interface PluginPageUsage {
  pageId: string
  title: string
  slug: string
  inDraft: boolean
  live: boolean
  href: string
  blocks: PluginBlockUsage[]
}

export interface PluginSitePartUsage {
  sitePartId: string
  kind: 'header' | 'footer'
  label: string
  inDraft: boolean
  live: boolean
  href: string
}

export interface PluginUsage {
  pageCount: number
  sitePartCount: number
  pages: PluginPageUsage[]
  siteParts: PluginSitePartUsage[]
}

export interface PluginScriptFile {
  path: string
  url: string
  size: number
}

export interface PluginsRow {
  id: string
  pluginId: string
  name: string
  description?: string
  version: string
  trust: string
  permissions: string[]
  origins: PluginsOrigin[]
  scripts: string[]
  scriptFiles?: PluginScriptFile[]
  status: 'enabled' | 'disabled' | 'pending_owner'
  settings: PluginsSetting[]
  endpoints?: PluginEndpoint[]
  blockTypes: string[]
  /** section, header or footer. Absent on a reply from before chrome plugins. */
  slot?: 'section' | 'header' | 'footer'
  css: string
  usage?: PluginUsage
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

export interface PluginsInstallFlags {
  trustScripts?: boolean
  confirmOrigins?: boolean
}

export interface PluginsState {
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
