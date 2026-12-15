import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { SettingsPayload } from '../utils/settings'
import { EMBED_PROVIDER_KEYS } from '#shared/settings'

export interface PreviewLinkStatus {
  enabled: boolean
  serverOff: boolean
  configured: boolean
}

// Preview links (G12): read-only draft links for people without a sign-in. Off by default.
export function useSecuritySettings() {
  const loading = ref(true)
  const saving = ref(false)
  const error = ref('')
  const saved = ref('')
  const allowed = ref<Record<string, boolean>>({})
  const hostText = ref('')
  const anyHost = ref(false)
  const previewEnabled = ref(false)
  const previewStatus = ref<PreviewLinkStatus | null>(null)
  const previewSaving = ref(false)
  const previewMessage = ref('')
  const confirmingRevokeAll = ref(false)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<SettingsPayload>('/settings')
      const current = data.settings.allowedEmbedProviders
      const next: Record<string, boolean> = {}
      for (const key of EMBED_PROVIDER_KEYS) next[key] = !current || current.includes(key)
      allowed.value = next
      hostText.value = (data.settings.choices?.embedHosts ?? []).join('\n')
      anyHost.value = data.settings.choices?.embedAnyHost ?? false
      previewEnabled.value = data.settings.previewLinks?.enabled ?? false
      previewStatus.value = await api<PreviewLinkStatus>('/preview-links/status')
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load settings.'
    } finally {
      loading.value = false
    }
  }

  async function save() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      const list = EMBED_PROVIDER_KEYS.filter((key) => allowed.value[key])
      const embedHosts = [...new Set(hostText.value.split(/\n/).map((line) => line.trim().toLowerCase()).filter(Boolean))]
      await api('/settings', { method: 'PATCH', body: { allowedEmbedProviders: list, choices: { embedHosts, embedAnyHost: anyHost.value } } })
      saved.value = 'Saved.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save settings.'
    } finally {
      saving.value = false
    }
  }

  async function savePreview() {
    previewSaving.value = true
    error.value = ''
    previewMessage.value = ''
    try {
      await api('/settings', { method: 'PATCH', body: { previewLinks: { enabled: previewEnabled.value } } })
      previewStatus.value = await api<PreviewLinkStatus>('/preview-links/status')
      previewMessage.value = previewEnabled.value ? 'Preview links are on.' : 'Preview links are off. Existing links stop working while they are off.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save.'
    } finally {
      previewSaving.value = false
    }
  }
  async function revokeAll() {
    previewSaving.value = true
    error.value = ''
    previewMessage.value = ''
    try {
      const r = await api<{ revoked: number }>('/preview-links/revoke-all', { method: 'POST', body: {} })
      previewMessage.value = r.revoked === 1 ? 'Ended 1 preview link.' : `Ended ${r.revoked} preview links.`
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not end the links.'
    } finally {
      previewSaving.value = false
      confirmingRevokeAll.value = false
    }
  }
  return { loading, saving, error, saved, allowed, hostText, anyHost, previewEnabled, previewStatus, previewSaving, previewMessage, confirmingRevokeAll, load, save, savePreview, revokeAll }
}
