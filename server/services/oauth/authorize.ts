import { randomBytes } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { ServiceCtx } from '../context'
import { appConnectionsOpen } from '../../repos/agent-settings'
import { issuerOrigin } from './issuer'
import { matchingRedirect, redirectHost } from './redirect'
import { resolveClient } from './clients'
import { resourceMatch } from './resource'
import { insertTransaction } from './store'
import { errorRedirect, jsonError, type OAuthOutcome } from './outcome'

export interface AuthorizeQuery {
  client_id?: string
  redirect_uri?: string
  response_type?: string
  code_challenge?: string
  code_challenge_method?: string
  scope?: string
  state?: string
  resource?: string
}

const CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/

function askedScopes(scope: string | undefined): string[] {
  return (scope ?? '').split(/\s+/).filter((item) => item === 'read' || item === 'draft')
}

export async function beginAuthorize(install: Database.Database, query: AuthorizeQuery, ip: string, now: Date, siteDb: (siteId: string) => ServiceCtx | null): Promise<OAuthOutcome> {
  const issuer = issuerOrigin()
  if (!issuer) return jsonError(404, 'not_found', 'OAuth is not switched on.')
  const clientId = query.client_id ?? ''
  const redirectUri = query.redirect_uri ?? ''
  const client = clientId ? await resolveClient(install, clientId, ip, now) : null
  if (!client || !redirectUri || !matchingRedirect(redirectUri, client?.redirectUris ?? [])) {
    return jsonError(400, 'invalid_request', 'The client or redirect URI is not registered.')
  }
  return checked(install, query, client.clientId, client.clientName, redirectUri, issuer, now, siteDb)
}

function checked(install: Database.Database, query: AuthorizeQuery, clientId: string, clientName: string | null, redirectUri: string, issuer: string, now: Date, siteDb: (siteId: string) => ServiceCtx | null): OAuthOutcome {
  const fail = (error: string, description: string) => errorRedirect(redirectUri, error, description, query.state, issuer)
  if (query.response_type !== 'code') return fail('unsupported_response_type', 'response_type must be code.')
  if (!query.code_challenge || query.code_challenge_method !== 'S256' || !CHALLENGE.test(query.code_challenge)) return fail('invalid_request', 'PKCE S256 is required.')
  const target = query.resource ? resourceMatch(install, query.resource) : null
  if (!target) return fail('invalid_target', 'resource must be this install\'s MCP address.')
  const site = siteDb(target.siteId)
  if (!site || !appConnectionsOpen(site.db, target.siteId)) return fail('access_denied', 'App connections are switched off for this site.')
  const id = randomBytes(32).toString('base64url')
  const scope = askedScopes(query.scope)
  insertTransaction(install, {
    id,
    clientId,
    clientName,
    redirectUri,
    redirectHost: redirectHost(redirectUri),
    codeChallenge: query.code_challenge,
    state: query.state ?? null,
    resource: target.resource,
    siteId: target.siteId,
    scope: scope.join(' ') || 'read',
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
  })
  return { type: 'redirect', location: `/oauth/consent/${id}` }
}
