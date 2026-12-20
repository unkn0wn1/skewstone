import { ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { emptyToNull } from '../utils/settings'

export interface InstallMail {
  transport: 'gmail' | 'none'
  googleConnected: boolean
  googleAccount: string | null
  from: string | null
  replyTo: string | null
  googleClientId: string | null
  clientSecretSet: boolean
  googleRedirectUri: string
  googleWorkspaceDomain: string | null
  affordances: { copyGoogleRedirectUri: boolean }
}

function useMailForm(mail: Ref<InstallMail | null>) {
  const googleClientId = ref('')
  const googleSecret = ref('')
  const googleWorkspaceDomain = ref('')
  const from = ref('')
  const replyTo = ref('')
  const testTo = ref('')

  function apply(data: InstallMail) {
    mail.value = data
    googleClientId.value = data.googleClientId ?? ''
    googleWorkspaceDomain.value = data.googleWorkspaceDomain ?? ''
    from.value = data.from ?? ''
    replyTo.value = data.replyTo ?? ''
    googleSecret.value = ''
  }

  return { googleClientId, googleSecret, googleWorkspaceDomain, from, replyTo, testTo, apply }
}

function useMailActions(form: ReturnType<typeof useMailForm>, open: (url: string) => unknown, error: Ref<string>, saved: Ref<string>) {
  const saving = ref(false)
  const connecting = ref(false)
  const testing = ref(false)
  const testResult = ref('')

  async function save() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      const body: Record<string, unknown> = {
        from: emptyToNull(form.from.value),
        reply_to: emptyToNull(form.replyTo.value),
        google_client_id: emptyToNull(form.googleClientId.value),
        google_workspace_domain: emptyToNull(form.googleWorkspaceDomain.value),
        reason: 'Saved from Global, Mail.',
      }
      if (form.googleSecret.value.trim()) body.google_client_secret = form.googleSecret.value.trim()
      form.apply(await api<InstallMail>('/install/mail', { method: 'PATCH', body }))
      saved.value = 'Email settings saved.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save email settings.'
    } finally {
      saving.value = false
    }
  }

  async function connect() {
    connecting.value = true
    error.value = ''
    try {
      const data = await api<{ url: string }>('/install/mail/google/start', { method: 'POST', body: { reason: 'Started from Global, Mail.' } })
      await open(data.url)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not start Google sign-in.'
      connecting.value = false
    }
  }

  async function disconnect() {
    error.value = ''
    try {
      form.apply(await api<InstallMail>('/install/mail', { method: 'PATCH', body: { disconnect: true, reason: 'Disconnected from Global, Mail.' } }))
      saved.value = 'Google Workspace is disconnected.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not disconnect Google Workspace.'
    }
  }

  async function sendTest() {
    testing.value = true
    testResult.value = ''
    error.value = ''
    try {
      const to = form.testTo.value.trim()
      await api('/install/mail/test', { method: 'POST', body: { reason: 'Test send from Global, Mail.', ...(to ? { to } : {}) } })
      testResult.value = to ? `A test email was sent to ${to}.` : 'A test email was sent to you.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not send a test email.'
    } finally {
      testing.value = false
    }
  }

  return { saving, connecting, testing, testResult, save, connect, disconnect, sendTest }
}

export function useInstallMail(open: (url: string) => unknown) {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const copiedRedirect = ref(false)
  const mail = ref<InstallMail | null>(null)
  const form = useMailForm(mail)
  const actions = useMailActions(form, open, error, saved)

  async function copyRedirectUri() {
    const uri = mail.value?.googleRedirectUri
    if (!uri || !mail.value?.affordances.copyGoogleRedirectUri) return
    if (await copyText(uri)) copiedRedirect.value = true
    else error.value = 'Copy did not work. Select the redirect URI and copy it by hand.'
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      form.apply(await api<InstallMail>('/install/mail'))
      copiedRedirect.value = false
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load the install mailer.'
    } finally {
      loading.value = false
    }
  }

  return {
    loading, error, saved, mail, load, copiedRedirect, copyRedirectUri,
    googleClientId: form.googleClientId, googleSecret: form.googleSecret, googleWorkspaceDomain: form.googleWorkspaceDomain, from: form.from, replyTo: form.replyTo, testTo: form.testTo,
    ...actions,
  }
}

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}
