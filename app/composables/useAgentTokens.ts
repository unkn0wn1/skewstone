import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { AgentTokenItem } from '../utils/agents'

export function useAgentTokenForm(token: () => AgentTokenItem | undefined, saved: (message: string, secret?: string) => void) {
  const initial = token()
  const name = ref(initial?.name ?? '')
  const access = ref<'read' | 'draft'>(initial?.access ?? 'draft')
  const days = ref(initial ? '' : '90')
  const never = ref(false)
  const keepExpiry = ref(true)
  const ips = ref((initial?.ipAllow ?? []).join(', '))
  const busy = ref(false)
  const error = ref('')

  function expiryFields(): Record<string, unknown> {
    if (never.value) return { expiresAt: null }
    if (days.value.trim() === '') return {}
    return { expiresInDays: Number(days.value) }
  }

  async function save() {
    busy.value = true
    error.value = ''
    try {
      const ipAllow = ips.value.split(/[,\s]+/).filter(Boolean)
      const base = { name: name.value.trim(), access: access.value, ipAllow: ipAllow.length ? ipAllow : null }
      const current = token()
      if (current) {
        const body: Record<string, unknown> = { ...base }
        if (!keepExpiry.value) Object.assign(body, expiryFields())
        await api(`/agent/tokens/${current.id}`, { method: 'PATCH', body })
        saved(`Saved "${base.name}".`)
      } else {
        const made = await api<{ secret: string }>('/agent/tokens', { method: 'POST', body: { ...base, ...expiryFields() } })
        saved(`Made "${base.name}".`, made.secret)
      }
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save that token.'
    } finally {
      busy.value = false
    }
  }

  return { name, access, days, never, keepExpiry, ips, busy, error, save }
}
