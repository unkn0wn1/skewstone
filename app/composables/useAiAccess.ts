import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface AiAccessToken {
  id: string
  name: string
  prefix: string
  access: 'read' | 'draft'
  status: string
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  kind?: 'bearer' | 'oauth'
  redirectHost?: string | null
}

export function useAiAccess(userId: () => string) {
  const tokens = ref<AiAccessToken[]>([])
  const secret = ref('')
  const error = ref('')
  const busy = ref(false)

  async function run(task: () => Promise<unknown>) {
    busy.value = true
    error.value = ''
    try {
      await task()
      tokens.value = (await api<{ tokens: AiAccessToken[] }>(`/users/${userId()}/tokens`)).tokens
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Something went wrong.'
    } finally {
      busy.value = false
    }
  }

  const load = () => run(async () => {})
  const issue = () => run(async () => {
    secret.value = (await api<{ secret: string }>(`/users/${userId()}/tokens`, { method: 'POST', body: {} })).secret
  })
  const regenerate = (token: AiAccessToken) => run(async () => {
    secret.value = (await api<{ secret: string }>(`/agent/tokens/${token.id}/regenerate`, { method: 'POST' })).secret
  })
  const revoke = (token: AiAccessToken) => run(() => api(`/agent/tokens/${token.id}`, { method: 'DELETE' }))

  return { tokens, secret, error, busy, load, issue, regenerate, revoke }
}
