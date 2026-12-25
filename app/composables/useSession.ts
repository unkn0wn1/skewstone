import type { Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { setDefaultSiteSlug } from '../utils/site-scope'
import { readWorkspaceMode, resolveDefaultWorkspaceMode, workspaceHomePath, type WorkspaceMode } from '../utils/workspace-mode'
import { holds, type Capabilities } from '#shared/capabilities'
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

interface SessionRefs {
  user: Ref<SessionUser | null>
  site: Ref<SessionSite | null>
  sites: Ref<SessionSiteChoice[]>
  capabilities: Ref<Capabilities>
  aiAvailable: Ref<boolean>
  loaded: Ref<boolean>
  landing: Ref<string | null>
  alias: Ref<string | null>
  noSitesMessage: Ref<string | null>
}

interface AuthMeResponse {
  user: SessionUser
  site: SessionSite | null
  sites?: SessionSiteChoice[]
  landing?: string | null
  alias?: string | null
  noSitesMessage?: string | null
  capabilities: Capabilities
  aiAvailable?: boolean
}

function resolveSessionMode(refs: SessionRefs): WorkspaceMode {
  return resolveDefaultWorkspaceMode({
    saved: readWorkspaceMode(),
    aiAvailable: refs.aiAvailable.value,
    canReadPages: holds(refs.capabilities.value, 'page.read'),
  })
}

function resolveSessionHomePath(refs: SessionRefs): string {
  if (refs.noSitesMessage.value) return '/no-sites'
  const mode = resolveSessionMode(refs)
  if (refs.sites.value.length < 2) return workspaceHomePath(mode)
  const start = refs.sites.value.find((s) => s.slug === (refs.alias.value ?? refs.landing.value))
  return !start || start.legacy ? workspaceHomePath(mode) : workspaceHomePath(mode, start.slug)
}

async function loadSession(refs: SessionRefs) {
  try {
    const data = await api<AuthMeResponse>('/auth/me')
    refs.user.value = data.user
    refs.site.value = data.site
    refs.sites.value = data.sites ?? []
    refs.capabilities.value = data.capabilities
    refs.aiAvailable.value = data.aiAvailable === true
    refs.landing.value = data.landing ?? null
    refs.alias.value = data.alias ?? null
    refs.noSitesMessage.value = data.noSitesMessage ?? null
    // One site keeps plain /api/v1. Several sites pin the short address to the site this session opens.
    const pin = refs.sites.value.length > 1
      ? (refs.sites.value.find((s) => s.slug === refs.alias.value)?.slug ?? refs.sites.value.find((s) => s.legacy)?.slug ?? null)
      : null
    setDefaultSiteSlug(pin)
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) throw error
    refs.user.value = null
    refs.site.value = null
    refs.capabilities.value = []
    refs.aiAvailable.value = false
    refs.noSitesMessage.value = null
  } finally {
    refs.loaded.value = true
  }
}

export function useSession() {
  const refs: SessionRefs = {
    user: useState<SessionUser | null>('session-user', () => null),
    site: useState<SessionSite | null>('session-site', () => null),
    sites: useState<SessionSiteChoice[]>('session-sites', () => []),
    capabilities: useState<Capabilities>('session-capabilities', () => []),
    aiAvailable: useState<boolean>('session-ai-available', () => false),
    loaded: useState('session-loaded', () => false),
    landing: useState<string | null>('session-landing', () => null),
    // The site a short address opens for this session (last site, else landing).
    alias: useState<string | null>('session-alias', () => null),
    // Set by the server when the person is signed in but on no site yet.
    noSitesMessage: useState<string | null>('session-no-sites', () => null),
  }

  const defaultWorkspaceMode = () => resolveSessionMode(refs)
  const homePath = () => resolveSessionHomePath(refs)
  const load = () => loadSession(refs)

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
    refs.user.value = data.user
    await load()
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST', body: {} })
    setDefaultSiteSlug(null)
    refs.user.value = null
    refs.capabilities.value = []
    refs.aiAvailable.value = false
    await navigateTo('/login')
  }

  return { ...refs, load, login, loginTotp, logout, homePath, defaultWorkspaceMode }
}
