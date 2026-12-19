import type Database from 'better-sqlite3'

export interface OAuthClientRow {
  clientId: string
  clientName: string | null
  redirectUris: string[]
  createdAt: string
  createdIp: string | null
}

export interface OAuthTransaction {
  id: string
  clientId: string
  clientName: string | null
  redirectUri: string
  redirectHost: string
  codeChallenge: string
  state: string | null
  resource: string
  siteId: string
  scope: string | null
  createdAt: string
  expiresAt: string
}

export interface OAuthCredential {
  id: string
  tokenId: string | null
  clientId: string
  kind: 'code' | 'access' | 'refresh'
  secretHash: string
  familyId: string
  replacedBy: string | null
  expiresAt: string
  resource: string
  codeChallenge: string | null
  redirectUri: string | null
  exchangedAt: string | null
  rejectedAt: string | null
  createdAt: string
}

type Raw = Record<string, unknown>

function clientOf(raw: Raw | undefined): OAuthClientRow | null {
  if (!raw) return null
  return {
    clientId: String(raw.clientId),
    clientName: (raw.clientName as string | null) ?? null,
    redirectUris: JSON.parse(String(raw.redirectUris)) as string[],
    createdAt: String(raw.createdAt),
    createdIp: (raw.createdIp as string | null) ?? null,
  }
}

export function clientById(install: Database.Database, id: string): OAuthClientRow | null {
  return clientOf(install.prepare('SELECT client_id AS clientId, client_name AS clientName, redirect_uris AS redirectUris, created_at AS createdAt, created_ip AS createdIp FROM oauth_clients WHERE client_id = ?').get(id) as Raw | undefined)
}

export function insertClient(install: Database.Database, row: OAuthClientRow): void {
  install.prepare('INSERT INTO oauth_clients (client_id, client_name, redirect_uris, created_at, created_ip) VALUES (?, ?, ?, ?, ?)').run(row.clientId, row.clientName, JSON.stringify(row.redirectUris), row.createdAt, row.createdIp)
}

export function sweepClients(install: Database.Database, now: Date): void {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()
  const unused = `client_id NOT IN (SELECT client_id FROM agent_tokens WHERE client_id IS NOT NULL)`
  install.prepare(`DELETE FROM oauth_clients WHERE created_at < ? AND ${unused}`).run(cutoff)
  const count = (install.prepare('SELECT count(*) AS n FROM oauth_clients').get() as { n: number }).n
  if (count <= 500) return
  install.prepare(`DELETE FROM oauth_clients WHERE client_id IN (SELECT client_id FROM oauth_clients WHERE ${unused} ORDER BY created_at ASC LIMIT ?)`).run(count - 500)
}

function txOf(raw: Raw | undefined): OAuthTransaction | null {
  if (!raw) return null
  return raw as unknown as OAuthTransaction
}

export function insertTransaction(install: Database.Database, row: OAuthTransaction): void {
  install.prepare(`INSERT INTO oauth_transactions (id, client_id, client_name, redirect_uri, redirect_host, code_challenge, state, resource, site_id, scope, created_at, expires_at)
    VALUES (@id, @clientId, @clientName, @redirectUri, @redirectHost, @codeChallenge, @state, @resource, @siteId, @scope, @createdAt, @expiresAt)`).run(row)
}

export function transactionById(install: Database.Database, id: string): OAuthTransaction | null {
  return txOf(install.prepare(`SELECT id, client_id AS clientId, client_name AS clientName, redirect_uri AS redirectUri, redirect_host AS redirectHost, code_challenge AS codeChallenge, state, resource, site_id AS siteId, scope, created_at AS createdAt, expires_at AS expiresAt FROM oauth_transactions WHERE id = ?`).get(id) as Raw | undefined)
}

export function deleteTransaction(install: Database.Database, id: string): void {
  install.prepare('DELETE FROM oauth_transactions WHERE id = ?').run(id)
}

const CREDENTIAL_SELECT = `SELECT id, token_id AS tokenId, client_id AS clientId, kind, secret_hash AS secretHash, family_id AS familyId, replaced_by AS replacedBy, expires_at AS expiresAt, resource, code_challenge AS codeChallenge, redirect_uri AS redirectUri, exchanged_at AS exchangedAt, rejected_at AS rejectedAt, created_at AS createdAt FROM oauth_credentials`

export function insertCredential(install: Database.Database, row: OAuthCredential): void {
  install.prepare(`INSERT INTO oauth_credentials (id, token_id, client_id, kind, secret_hash, family_id, replaced_by, expires_at, resource, code_challenge, redirect_uri, exchanged_at, rejected_at, created_at)
    VALUES (@id, @tokenId, @clientId, @kind, @secretHash, @familyId, @replacedBy, @expiresAt, @resource, @codeChallenge, @redirectUri, @exchangedAt, @rejectedAt, @createdAt)`).run(row)
}

export function credentialByHash(install: Database.Database, hash: string): OAuthCredential | null {
  return (install.prepare(`${CREDENTIAL_SELECT} WHERE secret_hash = ?`).get(hash) as OAuthCredential | undefined) ?? null
}

export function markCode(install: Database.Database, id: string, patch: { exchangedAt?: string; rejectedAt?: string }): void {
  if (patch.exchangedAt) install.prepare('UPDATE oauth_credentials SET exchanged_at = ? WHERE id = ?').run(patch.exchangedAt, id)
  if (patch.rejectedAt) install.prepare('UPDATE oauth_credentials SET rejected_at = ? WHERE id = ?').run(patch.rejectedAt, id)
}

export function markRefreshReplaced(install: Database.Database, id: string, replacedBy: string): void {
  install.prepare('UPDATE oauth_credentials SET replaced_by = ? WHERE id = ?').run(replacedBy, id)
}

export function cimdCached(install: Database.Database, url: string, now: Date): string | null {
  const row = install.prepare('SELECT document, expires_at AS expiresAt FROM oauth_cimd_cache WHERE url = ?').get(url) as { document: string; expiresAt: string } | undefined
  if (!row || row.expiresAt <= now.toISOString()) return null
  return row.document
}

export function saveCimd(install: Database.Database, url: string, document: string, expiresAt: string): void {
  install.prepare('INSERT INTO oauth_cimd_cache (url, document, expires_at) VALUES (?, ?, ?) ON CONFLICT(url) DO UPDATE SET document = excluded.document, expires_at = excluded.expires_at').run(url, document, expiresAt)
}
