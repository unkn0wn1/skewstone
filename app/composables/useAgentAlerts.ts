import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface AgentAlertsHook {
  url: string | null
  events: string[]
  secretSet: boolean
  allEvents: { key: string; label: string }[]
  volumeAlerts?: { tokenId: string; message: string; at: string }[]
}

export function useAgentAlerts(onMessage: (text: string) => void, onError: (text: string) => void) {
  const loading = ref(true)
  const saving = ref(false)
  const hook = ref<AgentAlertsHook | null>(null)
  const view = computed<AgentAlertsHook>(() => hook.value ?? { url: null, events: [], secretSet: false, allEvents: [], volumeAlerts: [] })
  const url = ref('')
  const events = ref<string[]>([])
  const secret = ref('')
  const clearSecret = ref(false)

  async function load() {
    loading.value = true
    try {
      const loaded = await api<AgentAlertsHook>('/agent/webhook')
      hook.value = loaded
      url.value = loaded.url ?? ''
      events.value = [...loaded.events]
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not load alert settings.')
    } finally {
      loading.value = false
    }
  }

  async function save() {
    saving.value = true
    try {
      const body: Record<string, unknown> = { url: url.value.trim() || null, events: events.value }
      if (secret.value) body.secret = secret.value
      else if (clearSecret.value) body.secret = null
      const saved = await api<AgentAlertsHook>('/agent/webhook', { method: 'PUT', body })
      hook.value = saved
      secret.value = ''
      clearSecret.value = false
      onMessage(saved.url ? 'Alert settings saved.' : 'Alerts are off.')
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not save alert settings.')
    } finally {
      saving.value = false
    }
  }

  async function sendTest() {
    try {
      await api('/agent/webhook/test', { method: 'POST', body: {} })
      onMessage('A test alert is on its way. It can take a few seconds.')
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not send a test.')
    }
  }

  function toggle(key: string, on: boolean) {
    events.value = on ? [...new Set([...events.value, key])] : events.value.filter((e) => e !== key)
  }

  async function revoke(tokenId: string) {
    try {
      await api(`/agent/tokens/${tokenId}`, { method: 'DELETE' })
      onMessage('Token revoked.')
      await load()
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not revoke that token.')
    }
  }

  return { loading, saving, hook, view, url, events, secret, clearSecret, load, save, sendTest, toggle, revoke }
}
