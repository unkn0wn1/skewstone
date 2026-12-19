// install.db sites rows. Queries only. The site file's own sites table is server/repos/sites.ts.
import type Database from 'better-sqlite3'

export interface InstallSiteRow {
  id: string
  slug: string
  name: string
  status: string
  storageRef: 'legacy' | 'v2'
  primaryHost: string | null
  lastPublishedAt: string | null
}

const LIST = `SELECT id, slug, name, status, storage_ref AS storageRef, primary_host AS primaryHost, last_published_at AS lastPublishedAt FROM sites`

/** When this site's release last went live. No row leaves the column unset. */
export function setLastPublishedAt(install: Database.Database, siteId: string, at: string): void {
  install.prepare('UPDATE sites SET last_published_at = ? WHERE id = ?').run(at, siteId)
}

/** Null when this install has no row for the site. Callers treat that as active. */
export function siteStatus(install: Database.Database, siteId: string): string | null {
  const row = install.prepare('SELECT status FROM sites WHERE id = ?').get(siteId) as { status: string } | undefined
  return row?.status ?? null
}

export function readLastPublishedAt(install: Database.Database, siteId: string): string | null {
  const row = install.prepare('SELECT last_published_at AS at FROM sites WHERE id = ?').get(siteId) as { at: string | null } | undefined
  return row?.at ?? null
}

/** Active and archived sites. Deleted and still-provisioning rows stay out. */
export function listInstallSites(install: Database.Database): InstallSiteRow[] {
  return install.prepare(`${LIST} WHERE status IN ('active', 'archived') ORDER BY name, id`).all() as InstallSiteRow[]
}

export function findInstallSite(install: Database.Database, siteId: string): InstallSiteRow | undefined {
  return install.prepare(`${LIST} WHERE id = ?`).get(siteId) as InstallSiteRow | undefined
}

export function setInstallSiteStatus(install: Database.Database, siteId: string, status: 'active' | 'archived'): void {
  install.prepare('UPDATE sites SET status = ? WHERE id = ?').run(status, siteId)
}

export function countActiveSites(install: Database.Database): number {
  return (install.prepare("SELECT count(*) AS n FROM sites WHERE status = 'active'").get() as { n: number }).n
}

export function lastBackupRun(install: Database.Database): { finishedAt: string | null; state: string; reason: string | null } | null {
  return (install.prepare('SELECT finished_at AS finishedAt, state, reason FROM backup_runs ORDER BY started_at DESC LIMIT 1').get() as
    | { finishedAt: string | null; state: string; reason: string | null }
    | undefined) ?? null
}
