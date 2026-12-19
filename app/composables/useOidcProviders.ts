import { ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface OidcProvider {
  id: string
  displayName: string
  issuer: string
  clientId: string
  scopes: string
  allowedDomains: string[]
  createAccounts: boolean
  trustEmail: boolean
  enabled: boolean
  entraTenant: string | null
  requireHd: boolean
  clientSecretSet: boolean
}

export interface OidcList {
  providers: OidcProvider[]
  requiredDomains: string[]
  callbackUrl: string | null
  originSet: boolean
}

interface OidcTest {
  issuer: string
  authorizationHost: string
}

function fail(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

function domainsOf(value: string): string[] {
  return value.split(/[\s,]+/).map((item) => item.trim().toLowerCase()).filter(Boolean)
}

function useOidcForm() {
  const editingId = ref<string | null>(null)
  const displayName = ref('')
  const issuer = ref('')
  const clientId = ref('')
  const clientSecret = ref('')
  const scopes = ref('openid email profile')
  const allowedDomains = ref('')
  const createAccounts = ref(false)
  const trustEmail = ref(false)
  const enabled = ref(true)
  const requiredDomains = ref('')

  function resetForm() {
    editingId.value = null
    displayName.value = ''
    issuer.value = ''
    clientId.value = ''
    clientSecret.value = ''
    scopes.value = 'openid email profile'
    allowedDomains.value = ''
    createAccounts.value = false
    trustEmail.value = false
    enabled.value = true
  }

  function edit(provider: OidcProvider) {
    editingId.value = provider.id
    displayName.value = provider.displayName
    issuer.value = provider.issuer
    clientId.value = provider.clientId
    clientSecret.value = ''
    scopes.value = provider.scopes
    allowedDomains.value = provider.allowedDomains.join(', ')
    createAccounts.value = provider.createAccounts
    trustEmail.value = provider.trustEmail
    enabled.value = provider.enabled
  }

  return { editingId, displayName, issuer, clientId, clientSecret, scopes, allowedDomains, createAccounts, trustEmail, enabled, requiredDomains, resetForm, edit }
}

function writeBody(form: ReturnType<typeof useOidcForm>, reason: string): Record<string, unknown> {
  const body: Record<string, unknown> = {
    display_name: form.displayName.value.trim(),
    issuer: form.issuer.value.trim(),
    client_id: form.clientId.value.trim(),
    scopes: form.scopes.value.trim(),
    allowed_domains: domainsOf(form.allowedDomains.value),
    create_accounts: form.createAccounts.value,
    trust_email: form.trustEmail.value,
    enabled: form.enabled.value,
    reason,
  }
  if (form.clientSecret.value.trim()) body.client_secret = form.clientSecret.value.trim()
  return body
}

function useOidcActions(form: ReturnType<typeof useOidcForm>, list: Ref<OidcList | null>, error: Ref<string>, saved: Ref<string>) {
  const saving = ref(false)
  const testing = ref(false)
  const testResult = ref('')

  function apply(data: OidcList) {
    list.value = data
    form.requiredDomains.value = data.requiredDomains.join(', ')
  }

  async function reload() {
    apply(await api<OidcList>('/install/oidc'))
  }

  async function save() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      if (form.editingId.value) await api(`/install/oidc/${form.editingId.value}`, { method: 'PATCH', body: writeBody(form, 'Saved from Global, Sign-in.') })
      else await api('/install/oidc', { method: 'POST', body: { ...writeBody(form, 'Added from Global, Sign-in.'), client_secret: form.clientSecret.value.trim() } })
      await reload()
      form.resetForm()
      saved.value = 'Sign-in provider saved.'
    } catch (err) {
      error.value = fail(err, 'Could not save the sign-in provider.')
    } finally {
      saving.value = false
    }
  }

  async function remove(provider: OidcProvider) {
    error.value = ''
    try {
      await api(`/install/oidc/${provider.id}`, { method: 'DELETE', body: { reason: 'Deleted from Global, Sign-in.' } })
      await reload()
      if (form.editingId.value === provider.id) form.resetForm()
      saved.value = 'Sign-in provider deleted.'
    } catch (err) {
      error.value = fail(err, 'Could not delete the sign-in provider.')
    }
  }

  async function test(provider?: OidcProvider) {
    testing.value = true
    testResult.value = ''
    error.value = ''
    try {
      const body = provider ? { provider_id: provider.id } : { issuer: form.issuer.value.trim() }
      const result = await api<OidcTest>('/install/oidc/test', { method: 'POST', body })
      testResult.value = `Discovery succeeded for ${result.issuer}. Authorization host: ${result.authorizationHost}.`
    } catch (err) {
      error.value = fail(err, 'Discovery failed.')
    } finally {
      testing.value = false
    }
  }

  async function saveRequired() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      await api('/install/oidc/required-domains', { method: 'PATCH', body: { domains: domainsOf(form.requiredDomains.value), reason: 'Saved from Global, Sign-in.' } })
      await reload()
      saved.value = 'Required sign-in domains saved.'
    } catch (err) {
      error.value = fail(err, 'Could not save required sign-in domains.')
    } finally {
      saving.value = false
    }
  }

  return { saving, testing, testResult, apply, save, remove, test, saveRequired }
}

export function useOidcProviders() {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const list = ref<OidcList | null>(null)
  const form = useOidcForm()
  const actions = useOidcActions(form, list, error, saved)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      actions.apply(await api<OidcList>('/install/oidc'))
    } catch (err) {
      error.value = fail(err, 'Could not load sign-in providers.')
    } finally {
      loading.value = false
    }
  }

  return { loading, error, saved, list, load, ...form, ...actions }
}
