// Email, Entra tenant and Google hd checks. The provider never grants a role.
import type { OidcProviderRow } from '../../repos/oidc-providers'

export interface TrustedIdentity {
  subject: string
  email: string
}

export type ClaimFail = 'email' | 'domain' | 'entra' | 'google' | 'subject'

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function emailDomain(email: string): string | null {
  const at = email.lastIndexOf('@')
  if (at < 1 || at === email.length - 1) return null
  return email.slice(at + 1).toLowerCase()
}

function allowed(provider: OidcProviderRow, email: string): boolean {
  const domain = emailDomain(email)
  return !!domain && provider.allowedDomains.includes(domain)
}

function truthyVerified(value: unknown): boolean | null {
  if (value === true || value === 'true') return true
  if (value === false || value === 'false') return false
  return null
}

function pickEmail(claims: Record<string, unknown>, provider: OidcProviderRow): string | null {
  const email = str(claims.email)
  if (email?.includes('@')) return email.toLowerCase()
  if (!provider.trustEmail || !provider.entraTenant) return null
  const preferred = str(claims.preferred_username)
  if (preferred?.includes('@')) return preferred.toLowerCase()
  return null
}

/** Apply the plan's email and tenant rules. Null means refuse. */
export function trustedIdentity(provider: OidcProviderRow, claims: Record<string, unknown>): { ok: true; identity: TrustedIdentity } | { ok: false; reason: ClaimFail } {
  const subject = str(claims.sub)
  if (!subject) return { ok: false, reason: 'subject' }
  if (provider.entraTenant) {
    const tid = str(claims.tid)
    if (!tid || tid.toLowerCase() !== provider.entraTenant.toLowerCase()) return { ok: false, reason: 'entra' }
  }
  if (provider.requireHd) {
    const hd = str(claims.hd)?.toLowerCase()
    if (!hd || !provider.allowedDomains.includes(hd)) return { ok: false, reason: 'google' }
  }
  const email = pickEmail(claims, provider)
  if (!email) return { ok: false, reason: 'email' }
  if (!allowed(provider, email)) return { ok: false, reason: 'domain' }
  const verified = truthyVerified(claims.email_verified)
  if (verified === false) return { ok: false, reason: 'email' }
  if (verified !== true) {
    if (!(provider.trustEmail && provider.entraTenant)) return { ok: false, reason: 'email' }
  }
  return { ok: true, identity: { subject, email } }
}
