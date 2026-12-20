import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { UserAffordances } from '#shared/capabilities'
import type { Role } from '#shared/roles'

export interface UserItem {
  id: string
  email: string
  name: string
  role: Role
  isOperator: boolean
  status: 'active' | 'deactivated'
  lastLoginAt: string | null
  totpEnabled?: boolean
  affordances: UserAffordances
}

function fail(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

function inviteNote(r: { existing?: boolean; inviteUrl?: string; emailConfigured?: boolean }): string {
  if (r.existing) return 'They already have an account, so they can sign in and open this site now.'
  if (!r.inviteUrl) return 'Invite sent. They will get an email with a link to set up their account.'
  return r.emailConfigured === false
    ? 'Invited, but this install cannot send email, so none was sent. Send them the link below yourself (it works once, for 7 days).'
    : 'Invited. Send them the link below (it works once, for 7 days).'
}

export function useUsersAdmin() {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const items = ref<UserItem[]>([])
  const inviting = ref(false)
  const inviteName = ref('')
  const inviteEmail = ref('')
  const inviteRole = ref<Role>('designer')
  const inviteLink = ref('')

  async function load(quiet = false) {
    if (!quiet) loading.value = true
    error.value = ''
    try {
      items.value = (await api<{ items: UserItem[] }>('/users')).items
    } catch (err) {
      error.value = fail(err, 'Could not load users.')
    } finally {
      loading.value = false
    }
  }

  async function act(task: () => Promise<void>, fallback: string, reloadOnError = false) {
    error.value = ''
    saved.value = ''
    try {
      await task()
    } catch (err) {
      error.value = fail(err, fallback)
      if (reloadOnError) await load()
    }
  }

  async function invite() {
    if (!inviteName.value.trim() || !inviteEmail.value.trim()) return
    inviting.value = true
    await act(async () => {
      const r = await api<{ existing?: boolean; inviteUrl?: string; emailConfigured?: boolean }>('/users', { method: 'POST', body: { name: inviteName.value.trim(), email: inviteEmail.value.trim(), role: inviteRole.value } })
      inviteLink.value = r.inviteUrl ?? ''
      inviteName.value = ''
      inviteEmail.value = ''
      inviteRole.value = 'designer'
      saved.value = inviteNote(r)
      await load()
    }, 'Could not invite that person.')
    inviting.value = false
  }

  const changeRole = (item: UserItem, role: string) => role === item.role
    ? Promise.resolve()
    : act(async () => {
      await api(`/users/${item.id}`, { method: 'PATCH', body: { role } })
      item.role = role as Role
      saved.value = `Updated ${item.name}'s role.`
    }, 'Could not change that role.', true)

  const saveOperator = (item: UserItem, on: boolean, role?: string) => act(async () => {
    await api(`/users/${item.id}`, { method: 'PATCH', body: role ? { isOperator: on, role } : { isOperator: on } })
    saved.value = on ? `${item.name} is now an operator.` : `${item.name} is no longer an operator.`
    await load()
  }, 'Could not change the operator setting.', true)

  const setStatus = (item: UserItem, status: 'active' | 'deactivated') => act(async () => {
    await api(`/users/${item.id}`, { method: 'PATCH', body: { status } })
    await load(true)
    saved.value = status === 'deactivated' ? `${item.name} is deactivated.` : `${item.name} can sign in again.`
  }, 'Could not update that account.')

  const resetTotp = (item: UserItem) => act(async () => {
    await api(`/users/${item.id}/totp/reset`, { method: 'POST', body: {} })
    item.totpEnabled = false
    item.affordances = { ...item.affordances, resetTotp: false }
    saved.value = `Two-factor sign-in is off for ${item.name}.`
  }, 'Could not reset two-factor sign-in.')

  return { loading, error, saved, items, inviting, inviteName, inviteEmail, inviteRole, inviteLink, load, invite, changeRole, saveOperator, setStatus, resetTotp }
}
