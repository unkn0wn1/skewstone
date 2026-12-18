import { api, ApiError } from '../utils/api'
import { setDefaultSiteSlug } from '../utils/site-scope'
import type { Capabilities } from '#shared/capabilities'
import type { Role } from '#shared/roles'

export interface SessionUser {
  id: string
  name: string
  email: string
  role: Role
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
  // The site a short address opens for this session (last site, else landing).
  const alias = useState<string | null>('session-alias', () => null)
  // Set by the server when the person is signed in but on no site yet.
  const noSitesMessage = useState<string | null>('session-no-sites', () => null)

  /** Where a signed-in person starts. One site, or the first site, is /pages. Any other site is /s/<slug>/pages. */
  function homePath(): string {
    if (noSitesMessage.value) return '/no-sites'
    if (sites.value.length < 2) return '/pages'
    const start = sites.value.find((s) => s.slug === (alias.value ?? landing.value))
    return !start || start.legacy ? '/pages' : `/s/${start.slug}/pages`
  }

  async function load() {
    try {
      const data = await api<{ user: SessionUser; site: SessionSite | null; sites?: SessionSiteChoice[]; landing?: string | null; alias?: string | null; noSitesMessage?: string | null; capabilities: Capabilities }>('/auth/me')
      user.value = data.user
      site.value = data.site
      sites.value = data.sites ?? []
      capabilities.value = data.capabilities
      landing.value = data.landing ?? null
      alias.value = data.alias ?? null
      noSitesMessage.value = data.noSitesMessage ?? null
      // One site keeps plain /api/v1. Several sites pin the short address to the site this session opens.
      const pin = sites.value.length > 1 ? (sites.value.find((s) => s.slug === alias.value)?.slug ?? sites.value.find((s) => s.legacy)?.slug ?? null) : null
      setDefaultSiteSlug(pin)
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
    // Load /auth/me so the short address, the switcher and the pinned API site match this session.
    await load()
    return { twoFactorRequired: false as const, user: data.user }
  }

  async function loginTotp(challenge: string, code: string) {
    const data = await api<{ user: SessionUser; site?: SessionSite }>('/auth/login/totp', { method: 'POST', body: { challenge, code } })
    user.value = data.user
    await load()
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST', body: {} })
    setDefaultSiteSlug(null)
    user.value = null
    capabilities.value = []
    await navigateTo('/login')
  }

  return { user, site, sites, capabilities, loaded, load, login, loginTotp, logout, homePath, noSitesMessage, landing, alias }
}
