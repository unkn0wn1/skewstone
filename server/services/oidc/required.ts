// Required-SSO domains: password, invite-password and reset refuse a non-operator. Operators keep a password path.
import { createHash } from 'node:crypto'
import { findIdentityByEmail, listIdentityAuth, type IdentityAuthRow } from '../../repos/identities'
import { listIdentityLinksFor } from '../../repos/identity-links'
import { listOidcProviders } from '../../repos/oidc-providers'
import { readInstallSetting } from '../../repos/install-settings'
import { insertInstallAudit } from '../../repos/install-audit'
import { findAuthToken } from '../../repos/auth-tokens'
import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { installOf, maybeInstallOf } from '../install-db'

const REQUIRED_KEY = 'oidc.required_domains'
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export const REQUIRED_SSO_LOGIN = 'Use company sign-in for this email.'
export const REQUIRED_SSO_INVITE = 'This invite must be accepted with a company sign-in button.'
export const REQUIRED_SSO_RESET = 'Use company sign-in for this email.'
export const OPERATOR_PASSWORD_LOCK = 'At least one operator must keep a password, so a provider outage cannot lock the install.'
export const SSO_ONLY_LOCK = 'That change would leave someone with no way to sign in.'

export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf('@')
  if (at < 1 || at === email.length - 1) return null
  return email.slice(at + 1).toLowerCase()
}

export function readRequiredDomains(ctx: ServiceCtx): string[] {
  const raw = readInstallSetting(installOf(ctx), REQUIRED_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function domainRequired(domains: string[], email: string): boolean {
  const domain = emailDomain(email)
  return !!domain && domains.includes(domain)
}

function auditRefusal(ctx: ServiceCtx, action: string, email: string): void {
  insertInstallAudit(installOf(ctx), {
    at: ctx.now().toISOString(),
    actorIdentityId: null,
    siteId: ctx.siteId,
    action: 'auth.oidc_required',
    detail: JSON.stringify({ action, domain: emailDomain(email) }),
  })
}

export function inRequiredDomain(ctx: ServiceCtx, email: string): boolean {
  return domainRequired(readRequiredDomains(ctx), email)
}

/** True when this invite must be accepted with a company sign-in button, not a password. */
export function inviteMustUseCompanySignIn(ctx: ServiceCtx, email: string): boolean {
  if (!maybeInstallOf(ctx)) return false
  return !passwordAllowedForEmail(ctx, email)
}

/** Button labels the invite page shows for this email, such as "Sign in with Company". */
export function inviteCompanySignInButtons(ctx: ServiceCtx, email: string): string[] {
  const install = maybeInstallOf(ctx)
  if (!install) return []
  const domain = emailDomain(email)
  const enabled = listOidcProviders(install).filter((row) => row.enabled)
  const covering = domain ? enabled.filter((row) => row.allowedDomains.includes(domain)) : []
  const rows = covering.length ? covering : enabled
  return rows.map((row) => `Sign in with ${row.displayName}`)
}

/** Operators keep a password path. Everyone else in a required domain cannot use a password. */
export function passwordAllowedForEmail(ctx: ServiceCtx, email: string): boolean {
  if (!domainRequired(readRequiredDomains(ctx), email)) return true
  const person = findIdentityByEmail(installOf(ctx), email.trim().toLowerCase())
  return !!person?.platformOperator
}

export function refusePasswordLogin(ctx: ServiceCtx, email: string): void {
  if (passwordAllowedForEmail(ctx, email)) return
  auditRefusal(ctx, 'login', email)
  throw new AppError('unauthenticated', REQUIRED_SSO_LOGIN)
}

export function skipPasswordReset(ctx: ServiceCtx, email: string): boolean {
  if (passwordAllowedForEmail(ctx, email)) return false
  auditRefusal(ctx, 'reset', email)
  return true
}

export function refusePasswordResetToken(ctx: ServiceCtx, identityId: string): void {
  const install = installOf(ctx)
  const person = listIdentityAuth(install).find((row) => row.id === identityId)
  if (!person || passwordAllowedForEmail(ctx, person.email)) return
  auditRefusal(ctx, 'reset', person.email)
  throw new AppError('validation_failed', REQUIRED_SSO_RESET)
}

export function invitePasswordAllowed(ctx: ServiceCtx, rawToken: string): boolean {
  const token = findAuthToken(installOf(ctx), sha256(rawToken))
  if (!token || token.purpose !== 'invite') return true
  const person = listIdentityAuth(installOf(ctx)).find((row) => row.id === token.identityId)
  if (!person) return true
  return passwordAllowedForEmail(ctx, person.email)
}

export function refuseInvitePassword(ctx: ServiceCtx, rawToken: string): void {
  if (invitePasswordAllowed(ctx, rawToken)) return
  const token = findAuthToken(installOf(ctx), sha256(rawToken))
  const person = token ? listIdentityAuth(installOf(ctx)).find((row) => row.id === token.identityId) : undefined
  if (person) auditRefusal(ctx, 'invite', person.email)
  throw new AppError('validation_failed', REQUIRED_SSO_INVITE)
}

function enabledCoverage(ctx: ServiceCtx, exceptId?: string, disableId?: string): { id: string; domains: string[] }[] {
  return listOidcProviders(installOf(ctx))
    .filter((row) => row.enabled && row.id !== exceptId && row.id !== disableId)
    .map((row) => ({ id: row.id, domains: row.allowedDomains }))
}

function covered(email: string, providers: { domains: string[] }[]): boolean {
  const domain = emailDomain(email)
  return !!domain && providers.some((row) => row.domains.includes(domain))
}

function hasPassword(row: IdentityAuthRow): boolean {
  return !!row.passwordHash
}

function operatorHasPassword(ctx: ServiceCtx): boolean {
  return listIdentityAuth(installOf(ctx)).some((row) => row.platformOperator && row.status === 'active' && hasPassword(row))
}

function ssoOnlyStranded(ctx: ServiceCtx, providers: { id: string; domains: string[] }[], required: string[]): IdentityAuthRow | undefined {
  const install = installOf(ctx)
  for (const person of listIdentityAuth(install)) {
    if (person.status === 'deactivated' || hasPassword(person)) continue
    const links = listIdentityLinksFor(install, person.id)
    const linkedEnabled = links.some((link) => providers.some((row) => row.id === link.providerId))
    if (linkedEnabled) continue
    if (covered(person.email, providers)) continue
    if (domainRequired(required, person.email) || links.length > 0) return person
  }
  return undefined
}

export function assertRequiredDomainsSafe(ctx: ServiceCtx, domains: string[]): void {
  if (domains.length && !operatorHasPassword(ctx)) {
    throw new AppError('invalid_state', OPERATOR_PASSWORD_LOCK)
  }
  const stranded = ssoOnlyStranded(ctx, enabledCoverage(ctx), domains)
  if (stranded) throw new AppError('invalid_state', SSO_ONLY_LOCK)
}

export function assertProviderKeepsSignIn(ctx: ServiceCtx, providerId: string, mode: 'delete' | 'disable'): void {
  const remaining = mode === 'delete' ? enabledCoverage(ctx, providerId) : enabledCoverage(ctx, undefined, providerId)
  const stranded = ssoOnlyStranded(ctx, remaining, readRequiredDomains(ctx))
  if (stranded) throw new AppError('invalid_state', SSO_ONLY_LOCK)
}

