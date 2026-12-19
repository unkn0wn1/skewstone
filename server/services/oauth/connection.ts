import { randomBytes } from 'node:crypto'
import type Database from 'better-sqlite3'
import { newId } from '../../../shared/ids'
import { audit } from '../audit'
import type { ActingAs, ServiceCtx } from '../context'
import { insertToken } from '../agent/token-store'
import { hashSecret, mintSecret, CODE_PREFIX } from './secrets'
import { insertCredential, type OAuthCredential, type OAuthTransaction } from './store'

const MONTH = 30 * 24 * 60 * 60 * 1000

export function connectionExpiry(consentAt: Date): string {
  return new Date(consentAt.getTime() + MONTH).toISOString()
}

/** Allow creates a new connection and a one-minute code. It does not reuse an older connection. */
export function issueConnection(ctx: ServiceCtx, install: Database.Database, tx: OAuthTransaction, person: ActingAs, access: 'read' | 'draft', now: Date): string {
  const id = newId('agentToken', now.getTime())
  const code = mintSecret(CODE_PREFIX)
  const createdAt = now.toISOString()
  const family = randomBytes(16).toString('base64url')
  insertToken(install, {
    id,
    ownerUserId: person.id,
    name: (tx.clientName || tx.redirectHost).slice(0, 120),
    secretHash: `oauth:${id}`,
    prefix: 'oauth',
    access,
    rules: [],
    limits: null,
    ipAllow: null,
    siteIds: null,
    status: 'active',
    pausedReason: null,
    expiresAt: connectionExpiry(now),
    createdAt,
    createdBy: person.id,
    createdSiteId: tx.siteId,
    lastUsedAt: null,
    lastUsedIp: null,
    revokedAt: null,
    kind: 'oauth',
    clientId: tx.clientId,
    clientName: tx.clientName,
    redirectHost: tx.redirectHost,
  })
  const credential: OAuthCredential = {
    id: randomBytes(16).toString('base64url'),
    tokenId: id,
    clientId: tx.clientId,
    kind: 'code',
    secretHash: hashSecret(code),
    familyId: family,
    replacedBy: null,
    expiresAt: new Date(now.getTime() + 60_000).toISOString(),
    resource: tx.resource,
    codeChallenge: tx.codeChallenge,
    redirectUri: tx.redirectUri,
    exchangedAt: null,
    rejectedAt: null,
    createdAt,
  }
  insertCredential(install, credential)
  audit(ctx, person, 'agent.oauth.consented', { type: 'agent_token', id }, { clientHost: tx.redirectHost, access, siteId: tx.siteId, via: 'oauth' })
  return code
}
