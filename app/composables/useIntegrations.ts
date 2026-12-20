import { ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { emptyToNull, type SettingsPayload } from '../utils/settings'

function useCloudflareToken(error: Ref<string>, saved: Ref<string>, saving: Ref<boolean>, reload: () => Promise<void>) {
  const cloudflareToken = ref('')

  function clearToken() {
    cloudflareToken.value = ''
  }

  async function saveCloudflare() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      if (cloudflareToken.value.trim()) {
        await api('/settings/secrets/cloudflare_token', { method: 'PUT', body: { value: cloudflareToken.value.trim() } })
        cloudflareToken.value = ''
      }
      saved.value = 'Cloudflare token saved. The zone is set when the site is installed, not on this screen.'
      await reload()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save the Cloudflare token.'
    } finally {
      saving.value = false
    }
  }

  return { cloudflareToken, clearToken, saveCloudflare }
}

function useGoogleMail(error: Ref<string>, saved: Ref<string>, saving: Ref<boolean>, reload: () => Promise<void>, open: (url: string) => unknown) {
  const connecting = ref(false)
  const testing = ref(false)
  const testResult = ref('')
  const mail = ref<SettingsPayload['mail'] | null>(null)
  const googleClientId = ref('')
  const googleSecret = ref('')
  const googleWorkspaceDomain = ref('')
  const from = ref('')
  const testTo = ref('')
  function apply(data: SettingsPayload) {
    mail.value = data.mail
    googleClientId.value = data.settings.mail.googleClientId ?? ''
    googleWorkspaceDomain.value = data.settings.mail.googleWorkspaceDomain ?? data.mail.googleWorkspaceDomain ?? ''
    from.value = data.settings.mail.from ?? ''
    googleSecret.value = ''
  }

  async function saveMail() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      await api('/settings', { method: 'PATCH', body: { mail: { googleClientId: emptyToNull(googleClientId.value), googleWorkspaceDomain: emptyToNull(googleWorkspaceDomain.value), from: emptyToNull(from.value) } } })
      if (googleSecret.value.trim()) {
        await api('/settings/secrets/google_oauth_client_secret', { method: 'PUT', body: { value: googleSecret.value.trim() } })
        googleSecret.value = ''
      }
      saved.value = 'Email settings saved.'
      await reload()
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
      const data = await api<{ url: string }>('/settings/mail/google/start', { method: 'POST', body: {} })
      await open(data.url)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not start Google sign-in.'
      connecting.value = false
    }
  }

  async function disconnect() {
    error.value = ''
    try {
      await api('/settings/mail/google/disconnect', { method: 'POST', body: {} })
      saved.value = 'Google Workspace is disconnected.'
      await reload()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not disconnect Google Workspace.'
    }
  }

  async function sendTest() {
    testing.value = true
    testResult.value = ''
    error.value = ''
    try {
      const body = testTo.value.trim() ? { to: testTo.value.trim() } : {}
      await api('/settings/mail/test', { method: 'POST', body })
      testResult.value = testTo.value.trim() ? `A test email was sent to ${testTo.value.trim()}.` : 'A test email was sent to you.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not send a test email.'
    } finally {
      testing.value = false
    }
  }

  return { connecting, testing, testResult, mail, googleClientId, googleSecret, googleWorkspaceDomain, from, testTo, apply, saveMail, connect, disconnect, sendTest }
}

function useCopyRedirect(mail: Ref<SettingsPayload['mail'] | null>, error: Ref<string>) {
  const copiedRedirect = ref(false)

  async function copyRedirectUri() {
    const uri = mail.value?.googleRedirectUri
    if (!uri || !mail.value?.affordances?.copyGoogleRedirectUri) return
    try {
      await navigator.clipboard.writeText(uri)
      copiedRedirect.value = true
    } catch {
      error.value = 'Copy did not work. Select the redirect URI and copy it by hand.'
    }
  }

  return { copiedRedirect, copyRedirectUri }
}

export function useIntegrations(open: (url: string) => unknown) {
  const loading = ref(true)
  const saving = ref(false)
  const error = ref('')
  const saved = ref('')
  const secretsSet = ref<Record<string, boolean>>({})
  const cloudflare = useCloudflareToken(error, saved, saving, load)
  const google = useGoogleMail(error, saved, saving, load, open)
  const copy = useCopyRedirect(google.mail, error)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<SettingsPayload>('/settings')
      secretsSet.value = data.secretsSet
      google.apply(data)
      cloudflare.clearToken()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load settings.'
    } finally {
      loading.value = false
    }
  }

  return {
    loading,
    saving,
    error,
    saved,
    secretsSet,
    cloudflareToken: cloudflare.cloudflareToken,
    saveCloudflare: cloudflare.saveCloudflare,
    connecting: google.connecting,
    testing: google.testing,
    testResult: google.testResult,
    mail: google.mail,
    googleClientId: google.googleClientId,
    googleSecret: google.googleSecret,
    googleWorkspaceDomain: google.googleWorkspaceDomain,
    from: google.from,
    testTo: google.testTo,
    copiedRedirect: copy.copiedRedirect,
    copyRedirectUri: copy.copyRedirectUri,
    saveMail: google.saveMail,
    connect: google.connect,
    disconnect: google.disconnect,
    sendTest: google.sendTest,
    load,
  }
}
