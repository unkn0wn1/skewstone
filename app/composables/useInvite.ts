import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface AcceptedInvite {
  user: { siteSlug?: string | null }
}

export function useInvite() {
  const token = ref('')
  const name = ref('')
  const password = ref('')
  const error = ref('')
  const done = ref(false)
  // After setup the person signs in, then lands on the site the invite was for (site #1 invites just go to the sign-in page).
  const signInTo = ref('/login')
  const busy = ref(false)
  // A link that cannot work (used, expired, unknown) is reported on load, in place of the form.
  const linkError = ref('')
  const checking = ref(true)
  const passwordAllowed = ref(true)

  async function check() {
    try {
      if (token.value) {
        const checked = await api<{ valid: true; passwordAllowed?: boolean }>('/auth/invite/check', { method: 'POST', body: { token: token.value } })
        passwordAllowed.value = checked.passwordAllowed !== false
      }
    } catch (err) {
      if (err instanceof ApiError && err.status !== 429) linkError.value = err.message
    } finally {
      checking.value = false
    }
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: {} })
  }

  async function accept() {
    busy.value = true
    error.value = ''
    try {
      const accepted = (await api('/auth/invite/accept', { method: 'POST', body: { token: token.value, name: name.value, password: password.value } })) as AcceptedInvite
      if (accepted.user.siteSlug) signInTo.value = `/login?next=${encodeURIComponent(`/s/${accepted.user.siteSlug}/pages`)}`
      done.value = true
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Something went wrong. Try the link again.'
    } finally {
      busy.value = false
    }
  }

  return { token, name, password, error, done, signInTo, busy, linkError, checking, passwordAllowed, check, signOut, accept }
}
