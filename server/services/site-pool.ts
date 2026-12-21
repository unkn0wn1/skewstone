// Multisite stage 6 (ADR 0025, ADR 0021 "SiteRuntime"): an LRU pool of open site runtimes with a cap. Every site is
// opened from sites/<id>/, including the one that used to be the process file. A site with queued jobs is pinned
// (never evicted) so the worker can drain it. Opening a site runs its migrations.
import { existsSync, mkdirSync } from 'node:fs'
import type Database from 'better-sqlite3'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { openDb } from '../db/client'
import type { MigrationFile } from '../db/migrate'
import { AppError } from './errors'
import { backupBeforePeopleStubDrop, linkInstall } from './install-db'
import { v2SitePaths, type StorageRef } from './multisite/site-paths'
import { ensureSitePlugins } from './plugins/load'
import { SiteRuntime } from './site-runtime'

export interface PoolSite { id: string; slug: string; storageRef: StorageRef; status: string }

export class SitePool {
  private open = new Map<string, SiteRuntime>()

  constructor(
    private readonly opts: {
      cap: number
      dataRoot: string
      migrations: () => MigrationFile[]
      /** The install.db that owns these sites; linked to each opened site (installOf). */
      install?: Database.Database
      /** A runtime this process already has open. Returned for that site id so the file is not opened twice. */
      opened?: () => SiteRuntime | null
      /** True when the site has queued jobs; such a site is never evicted. */
      hasPendingJobs?: (rt: SiteRuntime) => boolean
      /**
       * The running server sets this. Opening a site starts the same plugin check as boot; the caller awaits
       * `pluginsReady` before it reads the registry. Scripts, tests and the demo pool leave it off.
       */
      loadPlugins?: boolean
    },
  ) {}

  /** Start the boot check once per open. The pool stays synchronous; the request and the worker await the promise. */
  private startPlugins(rt: SiteRuntime): void {
    if (this.opts.loadPlugins) ensureSitePlugins(rt)
  }

  /** An already-open runtime, including the process file. Does not open or migrate. */
  runtimeOf(siteId: string): SiteRuntime | null {
    const current = this.opts.opened?.() ?? null
    if (current?.siteId === siteId) return current
    return this.open.get(siteId) ?? null
  }

  /** The runtime for a site row, opening (and migrating) it on first use. */
  get(site: PoolSite): SiteRuntime {
    // The process may already hold the moved site. A second connection would keep its own plugin registry.
    const current = this.opts.opened?.() ?? null
    if (current && current.siteId === site.id) {
      this.startPlugins(current)
      return current
    }
    // A classic row has no v2 file until the move copies it. Do not create an empty database in its place.
    if (site.storageRef === 'legacy' && !existsSync(v2SitePaths(this.opts.dataRoot, site.id).db)) {
      throw new AppError('not_found', 'That site was not found.')
    }
    const existing = this.open.get(site.id)
    if (existing) {
      this.open.delete(site.id)
      this.open.set(site.id, existing)
      this.startPlugins(existing)
      return existing
    }
    const paths = v2SitePaths(this.opts.dataRoot, site.id)
    mkdirSync(paths.root, { recursive: true })
    // A v2 site's people rows are projections of install.db, which already holds their access: nothing to copy first.
    const handle = openDb(paths.db, this.opts.migrations(), {
      beforeAccessDrop: () => {},
      beforePeopleStubDrop: this.opts.install ? backupBeforePeopleStubDrop(this.opts.install) : undefined,
    })
    if (this.opts.install) linkInstall(handle.db, this.opts.install)
    const rt = new SiteRuntime(site.id, paths, handle, createDefaultRegistry())
    this.open.set(site.id, rt)
    this.evict()
    if (this.open.has(site.id)) this.startPlugins(rt)
    return rt
  }

  size(): number {
    return this.open.size
  }

  has(siteId: string): boolean {
    return this.open.has(siteId)
  }

  /** Close the least recently used runtimes over the cap, skipping pinned ones. */
  evict(): void {
    for (const [id, rt] of this.open) {
      if (this.open.size <= this.opts.cap) return
      if (this.opts.hasPendingJobs?.(rt)) continue
      rt.handle.sqlite.close()
      this.open.delete(id)
    }
  }

  close(siteId: string): void {
    const rt = this.open.get(siteId)
    if (!rt) return
    rt.handle.sqlite.close()
    this.open.delete(siteId)
  }

  closeAll(): void {
    for (const rt of this.open.values()) rt.handle.sqlite.close()
    this.open.clear()
  }
}

/** Active sites from install.db, legacy first. */
export function activeSites(install: Database.Database): PoolSite[] {
  return (install
    .prepare(`SELECT id, slug, storage_ref AS storageRef, status FROM sites WHERE status = 'active' ORDER BY CASE storage_ref WHEN 'legacy' THEN 0 ELSE 1 END, created_at, id`)
    .all() as PoolSite[])
}

export function siteBySlug(install: Database.Database, slug: string): PoolSite | null {
  return (install.prepare(`SELECT id, slug, storage_ref AS storageRef, status FROM sites WHERE slug = ? AND status = 'active'`).get(slug.toLowerCase()) as PoolSite | undefined) ?? null
}
