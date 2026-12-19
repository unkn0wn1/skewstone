// install.db audit_events. Queries only.
import type Database from 'better-sqlite3'

export function insertInstallAudit(install: Database.Database, row: { at: string; actorIdentityId: string | null; siteId: string | null; action: string; detail: string }): void {
  install.prepare('INSERT INTO audit_events (at, actor_identity_id, site_id, action, detail) VALUES (?, ?, ?, ?, ?)').run(
    row.at, row.actorIdentityId, row.siteId, row.action, row.detail,
  )
}
