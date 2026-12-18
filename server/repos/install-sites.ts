// install.db sites rows. Queries only. The site file's own sites table is server/repos/sites.ts.
import type Database from 'better-sqlite3'

/** When this site's release last went live. No row leaves the column unset. */
export function setLastPublishedAt(install: Database.Database, siteId: string, at: string): void {
  install.prepare('UPDATE sites SET last_published_at = ? WHERE id = ?').run(at, siteId)
}

export function readLastPublishedAt(install: Database.Database, siteId: string): string | null {
  const row = install.prepare('SELECT last_published_at AS at FROM sites WHERE id = ?').get(siteId) as { at: string | null } | undefined
  return row?.at ?? null
}
