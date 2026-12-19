import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { currentSiteSlug } from '../utils/site-scope'
import type { PeopleAffordances } from '#shared/capabilities'
import type { Role } from '#shared/roles'

export interface PersonMembership {
  siteId: string
  slug: string
  name: string
  role: Role
  status: 'none' | 'invited' | 'active' | 'removed'
  disabledBy: string | null
  disabledByName: string | null
  disabledAt: string | null
}

export interface PersonItem {
  id: string
  email: string
  name: string
  status: 'invited' | 'active' | 'deactivated'
  lastLoginAt: string | null
  totpEnabled: boolean
  isOperator: boolean
  memberships: PersonMembership[]
  affordances: PeopleAffordances
}

export interface PeopleSite {
  id: string
  slug: string
  name: string
}

function fail(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

function siteListPath(): string {
  const session = useSession()
  const slug = currentSiteSlug() ?? session.alias.value ?? session.sites.value[0]?.slug
  const id = session.sites.value.find((site) => site.slug === slug)?.id ?? session.sites.value[0]?.id
  return id ? `/install/people?site_id=${encodeURIComponent(id)}` : '/install/people'
}

function inviteNote(inviteUrl: string, emailConfigured?: boolean): string {
  if (!inviteUrl) return 'Invite sent.'
  return emailConfigured === false ? 'Invited, but this install cannot send email. Send them the link below.' : 'Invited. Send them the link below.'
}

export function usePeople(scope: 'install' | 'site' = 'install') {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const people = ref<PersonItem[]>([])
  const sites = ref<PeopleSite[]>([])
  const inviting = ref(false)
  const inviteName = ref('')
  const inviteEmail = ref('')
  const inviteRole = ref<Role>('designer')
  const inviteSiteId = ref('')
  const inviteLink = ref('')
  const siteFilter = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const installPath = siteFilter.value ? `/install/people?site_id=${encodeURIComponent(siteFilter.value)}` : '/install/people'
      const listed = await api<{ people: PersonItem[]; sites: PeopleSite[] }>(scope === 'site' ? siteListPath() : installPath)
      people.value = listed.people
      sites.value = listed.sites
      if (!inviteSiteId.value && listed.sites[0]) inviteSiteId.value = listed.sites[0].id
    } catch (err) {
      error.value = fail(err, 'Could not load people.')
    } finally {
      loading.value = false
    }
  }

  async function act(task: () => Promise<void>, fallback: string) {
    error.value = ''
    saved.value = ''
    try {
      await task()
      await load()
    } catch (err) {
      error.value = fail(err, fallback)
    }
  }

  async function invite() {
    if (!inviteName.value.trim() || !inviteEmail.value.trim()) return
    inviting.value = true
    await act(async () => {
      const body: Record<string, unknown> = { name: inviteName.value.trim(), email: inviteEmail.value.trim(), role: inviteRole.value }
      if (scope === 'install' && inviteSiteId.value) body.site_id = inviteSiteId.value
      const path = scope === 'install' ? '/install/people/invite' : '/users'
      const r = await api<{ inviteUrl?: string | null; emailConfigured?: boolean }>(path, { method: 'POST', body })
      inviteLink.value = r.inviteUrl ?? ''
      inviteName.value = ''
      inviteEmail.value = ''
      saved.value = inviteNote(inviteLink.value, r.emailConfigured)
    }, 'Could not invite that person.')
    inviting.value = false
  }

  const patch = (person: PersonItem, body: Record<string, unknown>, ok: string) => act(async () => {
    await api(`/install/people/${person.id}`, { method: 'PATCH', body: { ...body, reason: 'Changed from the people screen.' } })
    saved.value = ok
  }, 'Could not update that person.')
  const deactivate = (person: PersonItem) => act(async () => {
    await api(`/install/people/${person.id}/deactivate`, { method: 'POST', body: { reason: 'Deactivated from Global.' } })
    saved.value = `${person.name} is deactivated.`
  }, 'Could not deactivate that account.')
  const reactivate = (person: PersonItem) => act(async () => {
    await api(`/install/people/${person.id}/reactivate`, { method: 'POST', body: { reason: 'Reactivated from Global.' } })
    saved.value = `${person.name} can sign in again.`
  }, 'Could not reactivate that account.')
  const resetTotp = (person: PersonItem) => act(async () => {
    await api(scope === 'install' ? `/install/people/${person.id}/totp` : `/users/${person.id}/totp/reset`, { method: 'POST', body: {} })
    saved.value = `Two-factor sign-in is off for ${person.name}.`
  }, 'Could not reset two-factor sign-in.')

  return {
    loading, error, saved, people, sites, inviting, inviteName, inviteEmail, inviteRole, inviteSiteId, inviteLink, siteFilter,
    load, invite, patch, deactivate, reactivate, resetTotp,
  }
}
