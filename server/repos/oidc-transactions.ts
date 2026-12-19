// install.db oidc_transactions. Queries only. Single use: take deletes the row.
import type Database from 'better-sqlite3'

export interface OidcTransactionRow {
  state: string
  providerId: string
  nonce: string
  pkceVerifier: string
  nextPath: string | null
  inviteTokenHash: string | null
  binderHash: string | null
  createdAt: string
  expiresAt: string
}

const SELECT = `SELECT state, provider_id AS providerId, nonce, pkce_verifier AS pkceVerifier, next_path AS nextPath, invite_token_hash AS inviteTokenHash, binder_hash AS binderHash, created_at AS createdAt, expires_at AS expiresAt FROM oidc_transactions`

export function insertOidcTransaction(install: Database.Database, row: OidcTransactionRow): void {
  install.prepare(`INSERT INTO oidc_transactions (state, provider_id, nonce, pkce_verifier, next_path, invite_token_hash, binder_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    row.state, row.providerId, row.nonce, row.pkceVerifier, row.nextPath, row.inviteTokenHash, row.binderHash, row.createdAt, row.expiresAt,
  )
}

/** Load and delete in one write. Null when the state is missing. */
export function takeOidcTransaction(install: Database.Database, state: string): OidcTransactionRow | undefined {
  return install.transaction(() => {
    const row = install.prepare(`${SELECT} WHERE state = ?`).get(state) as OidcTransactionRow | undefined
    if (row) install.prepare('DELETE FROM oidc_transactions WHERE state = ?').run(state)
    return row
  })()
}

export function deleteExpiredOidcTransactions(install: Database.Database, nowIso: string): void {
  install.prepare('DELETE FROM oidc_transactions WHERE expires_at < ?').run(nowIso)
}
