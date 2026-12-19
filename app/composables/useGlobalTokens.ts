import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { AgentTokenItem } from '../utils/agents'

export interface GlobalTokenItem extends AgentTokenItem {
  ownerName?: string
  ownerEmail?: string | null
}

export function useGlobalTokens() {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const tokens = ref<GlobalTokenItem[]>([])

  async function load() {
    loading.value = true
    error.value = ''
    try {
      tokens.value = (await api<{ tokens: GlobalTokenItem[] }>('/install/tokens')).tokens
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load tokens.'
      tokens.value = []
    } finally {
      loading.value = false
    }
  }

  async function setStatus(token: GlobalTokenItem, status: 'active' | 'paused') {
    error.value = ''
    saved.value = ''
    try {
      await api(`/install/tokens/${token.id}`, { method: 'PATCH', body: { status } })
      saved.value = status === 'paused' ? `Paused "${token.name}".` : `"${token.name}" is active again.`
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not change that token.'
    }
  }

  async function revoke(token: GlobalTokenItem) {
    error.value = ''
    saved.value = ''
    try {
      await api(`/install/tokens/${token.id}`, { method: 'DELETE' })
      saved.value = `Revoked "${token.name}".`
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not revoke that token.'
    }
  }

  return { loading, error, saved, tokens, load, setStatus, revoke }
}
