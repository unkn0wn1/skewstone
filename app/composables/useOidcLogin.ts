import { api } from '../utils/api'

export interface OidcLoginProvider {
  id: string
  displayName: string
}

const MESSAGES: Record<string, string> = {
  failed: 'Company sign-in did not finish. Try again, or use your password.',
  refused: 'Ask an operator to add you.',
  expired: 'That sign-in expired. Try again.',
  unavailable: 'Company sign-in is not available.',
  rate_limited: 'Too many sign-in attempts. Wait 15 minutes and try again.',
  invite: 'This invite is no longer valid. Ask for a new one.',
  invite_mismatch: 'That company account does not match this invite. Sign in with the invited email, or ask for a new invite.',
}

export function oidcErrorMessage(code: unknown): string {
  return typeof code === 'string' && MESSAGES[code] ? MESSAGES[code]! : ''
}

export function useOidcLogin() {
  const providers = ref<OidcLoginProvider[]>([])

  async function load() {
    try {
      const data = await api<{ providers: OidcLoginProvider[] }>('/auth/oidc/providers')
      providers.value = data.providers ?? []
    } catch {
      providers.value = []
    }
  }

  function startHref(providerId: string, next: string | null, invite?: string): string {
    const q = new URLSearchParams({ provider: providerId })
    if (next) q.set('next', next)
    if (invite) q.set('invite', invite)
    return `/api/v1/auth/oidc/start?${q.toString()}`
  }

  return { providers, load, startHref }
}
