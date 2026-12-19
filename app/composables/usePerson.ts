import { ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { AuditItem } from './usePublishing'
import type { GlobalTokenItem } from './useGlobalTokens'
import type { PersonItem, PeopleSite } from './usePeople'

function fail(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

async function fetchPerson(id: string) {
  return api<{ person: PersonItem; sites: PeopleSite[] }>(`/install/people/${encodeURIComponent(id)}`)
}

async function fetchTokens(id: string) {
  return (await api<{ tokens: GlobalTokenItem[] }>('/install/tokens')).tokens.filter((token) => token.ownerUserId === id)
}

async function fetchActivity(id: string) {
  return (await api<{ items: AuditItem[] }>(`/audit?actorId=${encodeURIComponent(id)}&pageSize=20`)).items
}

function spareSiteId(person: PersonItem, sites: PeopleSite[]): string {
  const taken = new Set(person.memberships.map((row) => row.siteId))
  return sites.find((site) => !taken.has(site.id))?.id ?? ''
}

export function usePerson(id: () => string) {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const person = ref<PersonItem | null>(null)
  const sites = ref<PeopleSite[]>([])
  const tokens = ref<GlobalTokenItem[]>([])
  const activity = ref<AuditItem[]>([])
  const addSiteId = ref('')
  const addRole = ref('designer')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const got = await fetchPerson(id())
      person.value = got.person
      sites.value = got.sites
      if (!addSiteId.value) addSiteId.value = spareSiteId(got.person, got.sites)
    } catch (err) {
      person.value = null
      error.value = fail(err, 'Could not load that person.')
    } finally {
      loading.value = false
    }
  }

  async function loadTokens() {
    try { tokens.value = await fetchTokens(id()) } catch { tokens.value = [] }
  }

  async function loadActivity() {
    try { activity.value = await fetchActivity(id()) } catch { activity.value = [] }
  }

  const patch = (body: Record<string, unknown>, ok: string) =>
    run(error, saved, load, () => api(`/install/people/${id()}`, { method: 'PATCH', body: { ...body, reason: 'Changed from the person page.' } }), ok, 'Could not update that person.')
  const deactivate = () =>
    run(error, saved, load, () => api(`/install/people/${id()}/deactivate`, { method: 'POST', body: { reason: 'Deactivated from Global.' } }), `${person.value?.name ?? 'This person'} is deactivated.`, 'Could not deactivate that account.')
  const reactivate = () =>
    run(error, saved, load, () => api(`/install/people/${id()}/reactivate`, { method: 'POST', body: { reason: 'Reactivated from Global.' } }), `${person.value?.name ?? 'This person'} can sign in again.`, 'Could not reactivate that account.')
  const resetTotp = () =>
    run(error, saved, load, () => api(`/install/people/${id()}/totp`, { method: 'POST', body: {} }), `Two-factor sign-in is off for ${person.value?.name ?? 'this person'}.`, 'Could not reset two-factor sign-in.')

  const setTokenStatus = (token: GlobalTokenItem, status: 'active' | 'paused') =>
    run(error, saved, loadTokens, () => api(`/install/tokens/${token.id}`, { method: 'PATCH', body: { status } }), status === 'paused' ? `Paused "${token.name}".` : `"${token.name}" is active again.`, 'Could not change that token.')
  const revokeToken = (token: GlobalTokenItem) =>
    run(error, saved, loadTokens, () => api(`/install/tokens/${token.id}`, { method: 'DELETE' }), `Revoked "${token.name}".`, 'Could not revoke that token.')

  return {
    loading, error, saved, person, sites, tokens, activity, addSiteId, addRole,
    load, loadTokens, loadActivity, patch, deactivate, reactivate, resetTotp, setTokenStatus, revokeToken,
  }
}

async function run(error: Ref<string>, saved: Ref<string>, reload: () => Promise<void>, task: () => Promise<unknown>, ok: string, fallback: string) {
  error.value = ''
  saved.value = ''
  try {
    await task()
    saved.value = ok
    await reload()
  } catch (err) {
    error.value = fail(err, fallback)
  }
}
