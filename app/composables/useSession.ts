import { api, ApiError } from '../utils/api'
import { setDefaultSiteSlug } from '../utils/site-scope'
import type { Capabilities } from '#shared/capabilities'
import type { Role } from '#shared/roles'

export interface SessionUser {
  id: string
  name: string
  email: string
  role: Role
  isOperator?: boolean
}

export interface SessionSite {
  name: string
  primaryDomain: string | null
}

/** A site this person can switch to (multisite stage 6). */
export interface SessionSiteChoice {
  id: string
  slug: string
  name: string
  role: Role
  legacy: boolean
}

export function useSession() {
  const user = useState<SessionUser | null>('session-user', () => null)
  const site = useState<SessionSite | null>('session-site', () => null)
  const sites = useState<SessionSiteChoice[]>('session-sites', () => [])
  const capabilities = useState<Capabilities>('session-capabilities', () => [])
  const loaded = useState('session-loaded', () => false)
  const landing = useState<string | null>('session-landing', () => null)
  // Set by the server when the person is signed in but on no site yet.
  const noSitesMessage = useState<string | null>('session-no-sites', () => null)

  /** Where a signed-in person starts: the landing site the server chose (this domain's site, else their first). Site #1 is plain /pages. */
  function homePath(): string {
    if (noSitesMessage.value) return '/no-sites'
    const start = sites.value.find((s) => s.slug === landing.value)
    return !start || start.legacy ? '/pages' : `/s/${start.slug}/pages`
  }

  async function load() {
    try {
      const data = await api<{ user: SessionUser; site: SessionSite | null; sites?: SessionSiteChoice[]; landing?: string | null; noSitesMessage?: string | null; capabilities: Capabilities }>('/auth/me')
      user.value = data.user
      site.value = data.site
      sites.value = data.sites ?? []
      capabilities.value = data.capabilities
      landing.value = data.landing ?? null
      noSitesMessage.value = data.noSitesMessage ?? null
      setDefaultSiteSlug(sites.value.find((s) => s.legacy)?.slug ?? null)
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error
      user.value = null
      site.value = null
      capabilities.value = []
      noSitesMessage.value = null
    } finally {
      loaded.value = true
    }
  }

  async function login(email: string, password: string, turnstileToken?: string) {
    const data = await api<{ user?: SessionUser; site?: SessionSite; twoFactorRequired?: boolean; challenge?: string }>('/auth/login', {
      method: 'POST',
      body: { email, password, ...(turnstileToken ? { turnstileToken } : {}) },
    })
    if (data.twoFactorRequired) {
      if (!data.challenge) throw new ApiError(500, 'internal', 'Sign-in did not return a code challenge.')
      return { twoFactorRequired: true as const, challenge: data.challenge }
    }
    if (!data.user) throw new ApiError(500, 'internal', 'Sign-in did not return an account.')
    user.value = data.user
    if (data.site) site.value = data.site
    else await load()
    loaded.value = true
    return { twoFactorRequired: false as const, user: data.user }
  }

  async function loginTotp(challenge: string, code: string) {
    const data = await api<{ user: SessionUser; site?: SessionSite }>('/auth/login/totp', { method: 'POST', body: { challenge, code } })
    user.value = data.user
    if (data.site) site.value = data.site
    else await load()
    loaded.value = true
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST', body: {} })
    setDefaultSiteSlug(null)
    user.value = null
    capabilities.value = []
    await navigateTo('/login')
  }

  return { user, site, sites, capabilities, loaded, load, login, loginTotp, logout, homePath, noSitesMessage }
}
