// Finish company sign-in: consume state, check the ID token, link, open a session. Skip Skewstone TOTP.
import { findIdentity } from '../../repos/identities'
import { insertInstallAudit } from '../../repos/install-audit'
import { findOidcProvider } from '../../repos/oidc-providers'
import { takeOidcTransaction } from '../../repos/oidc-transactions'
import { safeNext } from '../../../shared/safe-next'
import { sha256 } from '../auth'
import { demoMode } from '../demo-mode'
import { AppError } from '../errors'
import { installOf } from '../install-db'
import type { ServiceCtx } from '../context'
import { secretEqual } from '../oauth/pkce'
import { beginSession, type SessionOpened } from '../sign-in'
import { sitesFor } from '../multisite/sites'
import { trustedIdentity } from './claims'
import { exchangeOidcCode, oidcClientFor } from './client'
import type { OidcLoginCode } from './errors'
import { acceptInviteByOidc } from './invite'
import { linkOidcIdentity } from './link'
import { oidcCallbackUrl, readOidcClientSecret } from './providers'

export interface OidcCallbackOk extends SessionOpened {
  next: string
}

export interface OidcCallbackFail {
  error: OidcLoginCode
}

function fail(ctx: ServiceCtx, providerId: string | null, reason: string, code: OidcLoginCode): OidcCallbackFail {
  insertInstallAudit(installOf(ctx), {
    at: ctx.now().toISOString(),
    actorIdentityId: null,
    siteId: ctx.siteId,
    action: 'auth.oidc_failed',
    detail: JSON.stringify({ providerId, reason }),
  })
  return { error: code }
}

function binderMatches(binder: string | undefined, stored: string | null): boolean {
  if (!binder || !stored) return false
  return secretEqual(sha256(binder), stored)
}

function homeAfter(ctx: ServiceCtx, identityId: string): string {
  const install = installOf(ctx)
  const identity = findIdentity(install, identityId)
  const sites = identity ? sitesFor(install, identityId, identity.platformOperator) : []
  if (!sites.length) return '/no-sites'
  const start = sites[0]!
  return start.legacy || sites.length < 2 ? '/pages' : `/s/${start.slug}/pages`
}

async function checkedClaims(
  provider: NonNullable<ReturnType<typeof findOidcProvider>>,
  secret: string,
  query: { code?: string; state?: string; error?: string },
  taken: { pkceVerifier: string; state: string; nonce: string },
): Promise<{ ok: true; claims: Record<string, unknown>; issuer: string } | { ok: false; reason: string }> {
  try {
    const handle = await oidcClientFor(provider, secret)
    const claims = await exchangeOidcCode(handle, callbackUrl(query), { verifier: taken.pkceVerifier, state: taken.state, nonce: taken.nonce })
    const issuer = handle.discovery.issuer
    if (typeof claims.iss !== 'string' || claims.iss.replace(/\/$/, '') !== issuer.replace(/\/$/, '')) return { ok: false, reason: 'iss' }
    const now = Math.floor(Date.now() / 1000)
    if (typeof claims.iat !== 'number' || claims.iat > now + 60) return { ok: false, reason: 'iat' }
    if (typeof claims.exp !== 'number' || claims.exp <= now - 60) return { ok: false, reason: 'exp' }
    return { ok: true, claims, issuer }
  } catch {
    return { ok: false, reason: 'token' }
  }
}

function callbackUrl(query: { code?: string; state?: string; error?: string }): URL {
  const base = oidcCallbackUrl()
  if (!base) throw new AppError('not_set_up', 'SITEBUILDER_ORIGIN is not set.')
  const url = new URL(base)
  if (query.code) url.searchParams.set('code', query.code)
  if (query.state) url.searchParams.set('state', query.state)
  if (query.error) url.searchParams.set('error', query.error)
  return url
}

export async function finishOidcSignIn(ctx: ServiceCtx, query: { code?: string; state?: string; error?: string; binder?: string }): Promise<OidcCallbackOk | OidcCallbackFail> {
  if (demoMode()) throw new AppError('not_found', 'Not found.')
  if (query.error || !query.state || !query.code) return fail(ctx, null, 'callback', 'failed')
  const taken = takeOidcTransaction(installOf(ctx), query.state)
  if (!taken) return fail(ctx, null, 'state', 'expired')
  if (!binderMatches(query.binder, taken.binderHash)) return fail(ctx, taken.providerId, 'binder', 'failed')
  if (taken.expiresAt < ctx.now().toISOString()) return fail(ctx, taken.providerId, 'expired', 'expired')
  const provider = findOidcProvider(installOf(ctx), taken.providerId)
  if (!provider || !provider.enabled) return fail(ctx, taken.providerId, 'provider', 'unavailable')
  const secret = readOidcClientSecret(ctx, provider.id)
  if (!secret) return fail(ctx, provider.id, 'secret', 'unavailable')
  const checked = await checkedClaims(provider, secret, query, taken)
  if (!checked.ok) return fail(ctx, provider.id, checked.reason, 'failed')
  const trusted = trustedIdentity(provider, checked.claims)
  if (!trusted.ok) return fail(ctx, provider.id, trusted.reason, trusted.reason === 'email' || trusted.reason === 'domain' ? 'refused' : 'failed')
  return finishLinked(ctx, provider, checked.issuer, trusted.identity, taken)
}

function finishLinked(
  ctx: ServiceCtx,
  provider: NonNullable<ReturnType<typeof findOidcProvider>>,
  issuer: string,
  identity: { subject: string; email: string },
  taken: { inviteTokenHash: string | null; nextPath: string | null },
): OidcCallbackOk | OidcCallbackFail {
  const linked = taken.inviteTokenHash
    ? acceptInviteByOidc(ctx, provider, issuer, identity, taken.inviteTokenHash)
    : linkOidcIdentity(ctx, provider, issuer, identity)
  if (!linked.ok) {
    const code = linked.reason === 'invite_mismatch' ? 'invite_mismatch' : linked.reason === 'invite' ? 'invite' : 'refused'
    return fail(ctx, provider.id, linked.reason, code)
  }
  const opened = beginSession(ctx, linked.person, { via: 'oidc', providerId: provider.id, ...(taken.inviteTokenHash ? { invite: true } : {}) })
  const next = safeNext(taken.nextPath) ?? homeAfter(ctx, linked.person.id)
  return { ...opened, next }
}
