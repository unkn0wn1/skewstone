// Multisite stage 6 (ADR 0025, ADR 0021 "SiteRuntime"): an LRU pool of open site runtimes with a cap. Every site is
// opened from sites/<id>/, including the one that used to be the process file. A site with queued jobs is pinned
// (never evicted) so the worker can drain it. Opening a site runs its migrations.
import { existsSync, mkdirSync } from 'node:fs'
import type Database from 'better-sqlite3'
import type { H3Event } from 'h3'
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
  private leases = new Map<string, number>()
  private pendingClose = new Set<string>()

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

  private closeEntry(siteId: string): void {
    const rt = this.open.get(siteId)
    if (!rt) return
    rt.handle.sqlite.close()
    this.open.delete(siteId)
    this.pendingClose.delete(siteId)
  }

  private releaseLease(siteId: string): void {
    const count = this.leases.get(siteId) ?? 0
    if (count <= 0) return
    if (count === 1) {
      this.leases.delete(siteId)
      if (this.pendingClose.has(siteId)) this.closeEntry(siteId)
      if (this.open.size > this.opts.cap) this.evict()
    } else {
      this.leases.set(siteId, count - 1)
    }
  }

  private openOrReuse(site: PoolSite, holdLease: boolean): { runtime: SiteRuntime; pooled: boolean } {
    // The process may already hold the moved site. A second connection would keep its own plugin registry.
    const current = this.opts.opened?.() ?? null
    if (current && current.siteId === site.id) {
      this.startPlugins(current)
      return { runtime: current, pooled: false }
    }
    // A classic row has no v2 file until the move copies it. Do not create an empty database in its place.
    if (site.storageRef === 'legacy' && !existsSync(v2SitePaths(this.opts.dataRoot, site.id).db)) {
      throw new AppError('not_found', 'That site was not found.')
    }
    const existing = this.open.get(site.id)
    if (existing) {
      this.open.delete(site.id)
      this.open.set(site.id, existing)
      if (holdLease) this.leases.set(site.id, (this.leases.get(site.id) ?? 0) + 1)
      try {
        this.startPlugins(existing)
      } catch (err) {
        if (holdLease) this.releaseLease(site.id)
        throw err
      }
      return { runtime: existing, pooled: true }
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
    if (holdLease) this.leases.set(site.id, (this.leases.get(site.id) ?? 0) + 1)
    this.evict(site.id)
    try {
      if (this.open.has(site.id)) this.startPlugins(rt)
    } catch (err) {
      if (holdLease) this.releaseLease(site.id)
      throw err
    }
    return { runtime: rt, pooled: true }
  }

  /** An already-open runtime, including the process file. Does not open or migrate. */
  runtimeOf(siteId: string): SiteRuntime | null {
    const current = this.opts.opened?.() ?? null
    if (current?.siteId === siteId) return current
    return this.open.get(siteId) ?? null
  }

  /** The runtime for a site row, opening (and migrating) it on first use. */
  get(site: PoolSite): SiteRuntime {
    return this.openOrReuse(site, false).runtime
  }

  /** Acquire a pinned runtime for a site. Call `release()` (idempotent) when done so the pool can evict it. */
  acquire(site: PoolSite): { runtime: SiteRuntime; release: () => void } {
    const { runtime, pooled } = this.openOrReuse(site, true)
    if (!pooled) return { runtime, release: () => {} }
    let released = false
    const release = () => {
      if (released) return
      released = true
      this.releaseLease(site.id)
    }
    return { runtime, release }
  }

  /** Run sync or async work with a site pinned in the pool, releasing the lease once the work settles. */
  withSite<T>(site: PoolSite, fn: (rt: SiteRuntime) => Promise<T>): Promise<T>
  withSite<T>(site: PoolSite, fn: (rt: SiteRuntime) => T): T
  withSite<T>(site: PoolSite, fn: (rt: SiteRuntime) => T | Promise<T>): T | Promise<T> {
    const { runtime, release } = this.acquire(site)
    let result: T | Promise<T>
    try {
      result = fn(runtime)
    } catch (error) {
      release()
      throw error
    }
    if (result instanceof Promise || (typeof result === 'object' && result !== null && typeof (result as { then?: unknown }).then === 'function')) {
      return Promise.resolve(result).finally(release)
    }
    release()
    return result
  }

  size(): number {
    return this.open.size
  }

  has(siteId: string): boolean {
    return this.open.has(siteId)
  }

  /** Close the least recently used runtimes over the cap, skipping protected, leased and job-pinned ones. */
  evict(protectId?: string): void {
    for (const [id, rt] of this.open) {
      if (this.open.size <= this.opts.cap) return
      if (id === protectId) continue
      if ((this.leases.get(id) ?? 0) > 0) continue
      if (this.opts.hasPendingJobs?.(rt)) continue
      this.closeEntry(id)
    }
  }

  close(siteId: string): void {
    if (!this.open.has(siteId)) return
    if ((this.leases.get(siteId) ?? 0) > 0) {
      this.pendingClose.add(siteId)
      return
    }
    this.closeEntry(siteId)
  }

  closeAll(): void {
    for (const rt of this.open.values()) rt.handle.sqlite.close()
    this.open.clear()
    this.leases.clear()
    this.pendingClose.clear()
  }
}

/** Pin a pooled site runtime for the lifetime of an HTTP response, falling back to `get()` for synthetic test events. */
export function pinSiteToEvent(event: H3Event, pool: SitePool, site: PoolSite): SiteRuntime {
  const res = event.node?.res
  if (!res || typeof res.once !== 'function' || res.writableEnded || res.destroyed) {
    return pool.get(site)
  }
  const { runtime, release } = pool.acquire(site)
  const done = () => {
    release()
    if (typeof res.off === 'function') {
      res.off('close', done)
      res.off('finish', done)
    }
  }
  res.once('close', done)
  res.once('finish', done)
  return runtime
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
