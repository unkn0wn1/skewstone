import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { ActionInfo, AgentTokenItem, RulePreset } from '../utils/agents'

export function useAgentTokenForm(token: () => AgentTokenItem | undefined, saved: (message: string, secret?: string) => void) {
  const initial = token()
  const name = ref(initial?.name ?? '')
  const access = ref<'read' | 'draft'>(initial?.access ?? 'draft')
  const days = ref(initial ? '' : '90')
  const never = ref(false)
  const keepExpiry = ref(true)
  const ips = ref((initial?.ipAllow ?? []).join(', '))
  // Omitted site ids follow the owner (createAgentToken). A named list does not include sites they join later.
  const allSites = ref(initial?.siteIds == null)
  const siteIds = ref<string[]>([...(initial?.siteIds ?? [])])
  const busy = ref(false)
  const error = ref('')

  function expiryFields(): Record<string, unknown> {
    if (never.value) return { expiresAt: null }
    if (days.value.trim() === '') return {}
    return { expiresInDays: Number(days.value) }
  }

  function siteFields(current: AgentTokenItem | undefined): Record<string, unknown> | 'empty' {
    if (allSites.value) {
      // A new token is your own, so it may follow you. An existing token may only when its
      // affordance says so. Otherwise leave the stored list alone.
      if (current && current.affordances?.followOwner !== true) return {}
      return { siteIds: null }
    }
    if (!siteIds.value.length) return 'empty'
    return { siteIds: [...siteIds.value] }
  }

  async function save() {
    busy.value = true
    error.value = ''
    try {
      const ipAllow = ips.value.split(/[,\s]+/).filter(Boolean)
      const base = { name: name.value.trim(), access: access.value, ipAllow: ipAllow.length ? ipAllow : null }
      const current = token()
      const sites = siteFields(current)
      if (sites === 'empty') {
        error.value = 'Pick at least one site.'
        return
      }
      if (current) {
        const body: Record<string, unknown> = { ...base, ...sites }
        if (!keepExpiry.value) Object.assign(body, expiryFields())
        await api(`/agent/tokens/${current.id}`, { method: 'PATCH', body })
        saved(`Saved "${base.name}".`)
      } else {
        const made = await api<{ secret: string }>('/agent/tokens', { method: 'POST', body: { ...base, ...expiryFields(), ...sites } })
        saved(`Made "${base.name}".`, made.secret)
      }
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save that token.'
    } finally {
      busy.value = false
    }
  }

  return { name, access, days, never, keepExpiry, ips, allSites, siteIds, busy, error, save }
}

export interface AgentTokenList {
  tokens: AgentTokenItem[]
  gatewayEnabled: boolean
  allPaused: boolean
  appConnections?: boolean
  agentOrigin?: string | null
  privateDoor?: boolean
}

export interface AgentTokenPresets {
  presets: RulePreset[]
  actions: ActionInfo[]
}

export function useAgentTokenList(onMessage: (text: string) => void, onError: (text: string) => void) {
  const loading = ref(true)
  const tokens = ref<AgentTokenItem[]>([])
  const gatewayEnabled = ref(true)
  const allPaused = ref(false)
  const appConnections = ref(true)
  const switching = ref(false)
  const agentOrigin = ref<string | null>(null)
  const privateDoor = ref(false)
  const presets = ref<RulePreset[]>([])
  const actions = ref<ActionInfo[]>([])
  const pausing = ref(false)

  async function load() {
    loading.value = true
    try {
      const [list, pre] = await Promise.all([
        api<AgentTokenList>('/agent/tokens'),
        api<AgentTokenPresets>('/agent/presets'),
      ])
      tokens.value = list.tokens
      gatewayEnabled.value = list.gatewayEnabled
      allPaused.value = list.allPaused
      appConnections.value = list.appConnections !== false
      agentOrigin.value = list.agentOrigin ?? null
      privateDoor.value = list.privateDoor === true
      presets.value = pre.presets
      actions.value = pre.actions
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not load tokens.')
    } finally {
      loading.value = false
    }
  }

  async function run(job: () => Promise<unknown>, ok: string, fail: string) {
    try {
      await job()
      onMessage(ok)
      await load()
    } catch (err) {
      onError(err instanceof ApiError ? err.message : fail)
    }
  }

  async function setAllPaused(paused: boolean) {
    pausing.value = true
    await run(() => api('/agent/pause', { method: 'POST', body: { paused } }), paused ? 'All agents are paused.' : 'Agents are running again.', 'Could not change that.')
    pausing.value = false
  }

  const setStatus = (t: AgentTokenItem, status: 'active' | 'paused') => run(() => api(`/agent/tokens/${t.id}`, { method: 'PATCH', body: { status } }), status === 'paused' ? `Paused "${t.name}".` : `"${t.name}" is active again.`, 'Could not change that token.')

  const revoke = (t: AgentTokenItem) => run(() => api(`/agent/tokens/${t.id}`, { method: 'DELETE' }), `Revoked "${t.name}".`, 'Could not revoke it.')

  async function setAppConnections(enabled: boolean) {
    switching.value = true
    await run(
      () => api('/agent/app-connections', { method: 'POST', body: { enabled, reason: 'Changed in Settings, Agents.' } }),
      enabled ? 'AI apps can connect to this site.' : 'AI apps cannot connect to this site.',
      'Could not change that.',
    )
    switching.value = false
  }

  return { loading, tokens, gatewayEnabled, allPaused, appConnections, agentOrigin, privateDoor, presets, actions, pausing, switching, load, setAllPaused, setAppConnections, setStatus, revoke }
}
