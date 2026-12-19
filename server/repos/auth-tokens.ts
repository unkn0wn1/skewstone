// install.db auth_tokens. Queries only.
import type Database from 'better-sqlite3'

export interface AuthTokenRow {
  id: string
  identityId: string
  siteId: string
  purpose: string
  expiresAt: string
  usedAt: string | null
}

const SELECT = `SELECT id, identity_id AS identityId, site_id AS siteId, purpose, expires_at AS expiresAt, used_at AS usedAt FROM auth_tokens`

export function findAuthToken(install: Database.Database, id: string): AuthTokenRow | undefined {
  return install.prepare(`${SELECT} WHERE id = ?`).get(id) as AuthTokenRow | undefined
}

export function markAuthTokenUsed(install: Database.Database, id: string, usedAt: string): void {
  install.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').run(usedAt, id)
}
