// install.db oidc_providers and identity_links. Queries only.
import type Database from 'better-sqlite3'

export interface OidcProviderRow {
  id: string
  displayName: string
  issuer: string
  clientId: string
  scopes: string
  allowedDomains: string[]
  createAccounts: boolean
  trustEmail: boolean
  enabled: boolean
  entraTenant: string | null
  requireHd: boolean
  createdAt: string
  updatedAt: string
}

interface Raw {
  id: string
  displayName: string
  issuer: string
  clientId: string
  scopes: string
  allowedDomains: string
  createAccounts: number
  trustEmail: number
  enabled: number
  entraTenant: string | null
  requireHd: number
  createdAt: string
  updatedAt: string
}

const SELECT = `SELECT id, display_name AS displayName, issuer, client_id AS clientId, scopes, allowed_domains AS allowedDomains, create_accounts AS createAccounts, trust_email AS trustEmail, enabled, entra_tenant AS entraTenant, require_hd AS requireHd, created_at AS createdAt, updated_at AS updatedAt FROM oidc_providers`

function parseDomains(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function row(raw: Raw | undefined): OidcProviderRow | undefined {
  if (!raw) return undefined
  return {
    ...raw,
    allowedDomains: parseDomains(raw.allowedDomains),
    createAccounts: raw.createAccounts === 1,
    trustEmail: raw.trustEmail === 1,
    enabled: raw.enabled === 1,
    requireHd: raw.requireHd === 1,
  }
}

export function listOidcProviders(install: Database.Database): OidcProviderRow[] {
  return (install.prepare(`${SELECT} ORDER BY display_name, id`).all() as Raw[]).map((item) => row(item)!)
}

export function findOidcProvider(install: Database.Database, id: string): OidcProviderRow | undefined {
  return row(install.prepare(`${SELECT} WHERE id = ?`).get(id) as Raw | undefined)
}

export function insertOidcProvider(install: Database.Database, item: OidcProviderRow): void {
  install.prepare(`INSERT INTO oidc_providers (id, display_name, issuer, client_id, scopes, allowed_domains, create_accounts, trust_email, enabled, entra_tenant, require_hd, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    item.id, item.displayName, item.issuer, item.clientId, item.scopes, JSON.stringify(item.allowedDomains),
    item.createAccounts ? 1 : 0, item.trustEmail ? 1 : 0, item.enabled ? 1 : 0, item.entraTenant, item.requireHd ? 1 : 0,
    item.createdAt, item.updatedAt,
  )
}

export function updateOidcProviderRow(install: Database.Database, item: OidcProviderRow): void {
  install.prepare(`UPDATE oidc_providers SET display_name = ?, issuer = ?, client_id = ?, scopes = ?, allowed_domains = ?, create_accounts = ?, trust_email = ?, enabled = ?, entra_tenant = ?, require_hd = ?, updated_at = ? WHERE id = ?`).run(
    item.displayName, item.issuer, item.clientId, item.scopes, JSON.stringify(item.allowedDomains),
    item.createAccounts ? 1 : 0, item.trustEmail ? 1 : 0, item.enabled ? 1 : 0, item.entraTenant, item.requireHd ? 1 : 0,
    item.updatedAt, item.id,
  )
}

export function deleteOidcProviderRow(install: Database.Database, id: string): void {
  install.prepare('DELETE FROM identity_links WHERE provider_id = ?').run(id)
  install.prepare('DELETE FROM oidc_transactions WHERE provider_id = ?').run(id)
  install.prepare('DELETE FROM oidc_providers WHERE id = ?').run(id)
}

export function countOidcLinks(install: Database.Database, providerId: string): number {
  return (install.prepare('SELECT COUNT(*) AS n FROM identity_links WHERE provider_id = ?').get(providerId) as { n: number }).n
}
