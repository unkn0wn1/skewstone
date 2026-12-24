import { randomBytes } from 'node:crypto'
import type Database from 'better-sqlite3'
import { audit } from '../audit'
import type { ServiceCtx } from '../context'
import { agentsPaused } from '../agent/tokens'
import { setToken, tokenById, usableOn } from '../agent/token-store'
import { principalOnSite } from '../multisite/principal'
import { appConnectionsOpen } from '../../repos/agent-settings'
import { hashSecret, mintSecret, ACCESS_PREFIX, REFRESH_PREFIX } from './secrets'
import { pkceMatches, secretEqual } from './pkce'
import { resourceMatch } from './resource'
import { credentialByHash, insertCredential, markCode, markRefreshReplaced, type OAuthCredential } from './store'
import { jsonError, type OAuthOutcome } from './outcome'

const HOUR = 60 * 60 * 1000

export interface TokenForm {
  grant_type?: string
  code?: string
  code_verifier?: string
  refresh_token?: string
  client_id?: string
  resource?: string
  redirect_uri?: string
}

function tokenBody(access: string, refresh: string, resource: string, scope: string) {
  return { access_token: access, token_type: 'Bearer', expires_in: 3600, refresh_token: refresh, scope, resource }
}

function pair(install: Database.Database, cred: OAuthCredential, resource: string, scope: string, now: Date) {
  const access = mintSecret(ACCESS_PREFIX)
  const refresh = mintSecret(REFRESH_PREFIX)
  const at = now.toISOString()
  const accessRow: OAuthCredential = { ...cred, id: randomBytes(16).toString('base64url'), kind: 'access', secretHash: hashSecret(access), replacedBy: null, expiresAt: new Date(now.getTime() + HOUR).toISOString(), resource, codeChallenge: null, redirectUri: null, exchangedAt: null, rejectedAt: null, createdAt: at }
  const refreshRow: OAuthCredential = { ...accessRow, id: randomBytes(16).toString('base64url'), kind: 'refresh', secretHash: hashSecret(refresh), expiresAt: tokenById(install, cred.tokenId ?? '')?.expiresAt ?? accessRow.expiresAt }
  insertCredential(install, accessRow)
  insertCredential(install, refreshRow)
  return tokenBody(access, refresh, resource, scope)
}

function scopeOf(install: Database.Database, tokenId: string | null): string {
  const token = tokenId ? tokenById(install, tokenId) : null
  return token?.access === 'draft' ? 'read draft' : 'read'
}

export function exchangeCode(install: Database.Database, form: TokenForm, now: Date): OAuthOutcome {
  const code = credentialByHash(install, hashSecret(form.code ?? ''))
  if (!code || code.kind !== 'code' || !secretEqual(code.secretHash, hashSecret(form.code ?? ''))) return jsonError(400, 'invalid_grant', 'That code is not valid.')
  if (form.client_id !== code.clientId) return jsonError(400, 'invalid_client', 'The client does not match the code.')
  if (code.rejectedAt || code.exchangedAt || code.expiresAt <= now.toISOString()) return used(install, code, now)
  if (form.redirect_uri !== code.redirectUri) return jsonError(400, 'invalid_grant', 'redirect_uri does not match.')
  const target = form.resource ? resourceMatch(install, form.resource) : null
  if (!target || target.resource !== code.resource) return jsonError(400, 'invalid_target', 'resource does not match the code.')
  if (!form.code_verifier || !code.codeChallenge || !pkceMatches(form.code_verifier, code.codeChallenge)) {
    markCode(install, code.id, { rejectedAt: now.toISOString() })
    return jsonError(400, 'invalid_grant', 'The code verifier does not match.')
  }
  const body = install.transaction(() => {
    markCode(install, code.id, { exchangedAt: now.toISOString() })
    return pair(install, code, code.resource, scopeOf(install, code.tokenId), now)
  })()
  return { type: 'json', status: 200, body }
}

function used(install: Database.Database, code: OAuthCredential, now: Date): OAuthOutcome {
  if (code.exchangedAt && code.tokenId) revokeConnection(install, code.tokenId, now, null, 'code_replay')
  return jsonError(400, 'invalid_grant', 'That code has already been used.')
}

function blocked(ctx: ServiceCtx | null): 'temporarily_unavailable' | 'invalid_grant' | null {
  if (!ctx) return 'invalid_grant'
  if (agentsPaused(ctx) || !appConnectionsOpen(ctx.db, ctx.siteId)) return 'temporarily_unavailable'
  return null
}

function refreshTarget(
  install: Database.Database,
  token: NonNullable<ReturnType<typeof tokenById>>,
  form: TokenForm,
  openSite: (siteId: string) => ServiceCtx | null,
): { resource: string } | OAuthOutcome {
  const target = form.resource ? resourceMatch(install, form.resource) : null
  if (!target || !usableOn(token, target.siteId) || !principalOnSite(install, token.ownerUserId, target.siteId)) return jsonError(400, 'invalid_grant', 'This person cannot open that site.')
  const why = blocked(openSite(target.siteId))
  if (why === 'temporarily_unavailable') return jsonError(400, 'temporarily_unavailable', 'App connections are paused for this site. Try again later.')
  if (why) return jsonError(400, 'invalid_grant', 'That site is not available.')
  return { resource: target.resource }
}

function validateRefresh(
  install: Database.Database,
  form: TokenForm,
  now: Date,
  openSite: (siteId: string) => ServiceCtx | null,
): { current: OAuthCredential; tokenId: string; resource: string } | OAuthOutcome {
  const secretHash = hashSecret(form.refresh_token ?? '')
  const current = credentialByHash(install, secretHash)
  if (!current || current.kind !== 'refresh' || !secretEqual(current.secretHash, secretHash)) return jsonError(400, 'invalid_grant', 'That refresh token is not valid.')
  if (form.client_id !== current.clientId) return jsonError(400, 'invalid_client', 'The client does not match.')
  const token = current.tokenId ? tokenById(install, current.tokenId) : null
  const nowIso = now.toISOString()
  if (!token || token.status === 'revoked' || (token.expiresAt && token.expiresAt <= nowIso)) return jsonError(400, 'invalid_grant', 'This connection is no longer valid.')
  if (current.expiresAt <= nowIso) return jsonError(400, 'invalid_grant', 'That refresh token has expired.')
  if (current.replacedBy) return reused(install, token.id, now, openSite(token.createdSiteId))
  if (token.status === 'paused') return jsonError(400, 'temporarily_unavailable', 'This connection is paused. Try again later.')
  const target = refreshTarget(install, token, form, openSite)
  if ('type' in target) return target
  return { current, tokenId: token.id, resource: target.resource }
}

export function exchangeRefresh(install: Database.Database, form: TokenForm, now: Date, openSite: (siteId: string) => ServiceCtx | null): OAuthOutcome {
  const checked = validateRefresh(install, form, now, openSite)
  if ('type' in checked) return checked
  const issued = install.transaction(() => {
    const next = pair(install, checked.current, checked.resource, scopeOf(install, checked.tokenId), now)
    const created = credentialByHash(install, hashSecret(String(next.refresh_token)))
    if (created) markRefreshReplaced(install, checked.current.id, created.id)
    return next
  })()
  return { type: 'json', status: 200, body: issued }
}

function reused(install: Database.Database, tokenId: string, now: Date, ctx: ServiceCtx | null): OAuthOutcome {
  revokeConnection(install, tokenId, now, ctx, 'refresh_reuse')
  return jsonError(400, 'invalid_grant', 'That refresh token was already used.')
}

/** RFC 7009. An unknown token is still a success for the caller. Revoking either credential revokes the connection. */
export function revokePresented(install: Database.Database, secret: string, now: Date, openSite: (siteId: string) => ServiceCtx | null): void {
  const cred = credentialByHash(install, hashSecret(secret))
  if (!cred?.tokenId || !secretEqual(cred.secretHash, hashSecret(secret))) return
  const token = tokenById(install, cred.tokenId)
  if (!token || token.status === 'revoked') return
  const ctx = openSite(token.createdSiteId)
  const actor = principalOnSite(install, token.ownerUserId, token.createdSiteId)
  revokeConnection(install, token.id, now, ctx, 'rfc7009')
  if (ctx && actor) audit(ctx, { ...actor, agent: { tokenId: token.id, tokenName: token.name, via: 'oauth' } }, 'agent.token.revoked', { type: 'agent_token', id: token.id }, { name: token.name, via: 'oauth' })
}

export function revokeConnection(install: Database.Database, tokenId: string, now: Date, ctx: ServiceCtx | null, reason: string): void {
  const token = tokenById(install, tokenId)
  if (!token || token.status === 'revoked') return
  setToken(install, tokenId, { status: 'revoked', revokedAt: now.toISOString(), pausedReason: reason })
  const actor = principalOnSite(install, token.ownerUserId, token.createdSiteId)
  if (ctx && actor && reason === 'refresh_reuse') {
    audit(ctx, { ...actor, agent: { tokenId, tokenName: token.name, via: 'oauth' } }, 'agent.oauth.refresh_reused', { type: 'agent_token', id: tokenId }, { via: 'oauth' })
  }
}
