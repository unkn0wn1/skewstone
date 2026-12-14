// An identity's name and status live in install.db; each site it belongs to keeps a copy in its own `users` table so
// foreign keys hold and the Users screen can list it. Call this after the identity changes in install.db (an invite is
// accepted, a name changes) so those copies do not go stale.
import type Database from 'better-sqlite3'
import type { SitePool } from '../site-pool'
import { ensurePerson } from './sites'

interface MemberSite { id: string; slug: string; storageRef: 'legacy' | 'v2'; status: string }

export function refreshPerson(install: Database.Database, pool: SitePool, identityId: string, now: () => Date = () => new Date()): void {
  const person = install.prepare('SELECT id, email, name, status FROM identities WHERE id = ?').get(identityId) as
    | { id: string; email: string; name: string; status: 'invited' | 'active' | 'deactivated' }
    | undefined
  if (!person) return
  const sites = install
    .prepare(
      `SELECT s.id, s.slug, s.storage_ref AS storageRef, s.status FROM sites s
       JOIN memberships m ON m.site_id = s.id WHERE m.identity_id = ? AND s.status = 'active'`,
    )
    .all(identityId) as MemberSite[]
  // A classic site file (site #1) is the source install.db mirrors from, so its row is left alone.
  for (const site of sites) if (site.storageRef !== 'legacy') ensurePerson(pool.get(site).ctx(now), person)
}
