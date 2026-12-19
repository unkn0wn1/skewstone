// System status for operators: version, disk, last backup, and one row per site.
// See docs/16-operations.md#monitoring.
import { statfsSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { lastBackupRun, listInstallSites, readLastPublishedAt } from '../repos/install-sites'
import { jobCounts, lastRelease, oldestQueuedAt, recentFailedJobs } from '../repos/site-queue'
import type { ServiceCtx } from './context'
import { maybeInstallOf } from './install-db'
import { useMultisite } from './multisite/state'
import type { SiteRuntime } from './site-runtime'
import { runningAppVersion } from './app-version'

/** The database file and data directory of the site this request is for (not always site #1's). */
export function systemPaths(ctx: Pick<ServiceCtx, 'paths'>, fallbackDb: () => string): { dbPath: string; dataDir: string } {
  const db = ctx.paths?.db ?? fallbackDb()
  return { dbPath: db, dataDir: db === ':memory:' ? '.' : dirname(db) }
}

export interface SystemPaths {
  version: string
  dbPath: string
  dataDir: string
}

function disk(dir: string) {
  try {
    const s = statfsSync(dir)
    const total = s.blocks * s.bsize
    const free = s.bavail * s.bsize
    return { totalBytes: total, freeBytes: free, usedPercent: total ? Math.round(((total - free) / total) * 100) : null }
  } catch {
    return null
  }
}

function fileSize(path: string): number | null {
  try {
    return statSync(path).size + (statSync(`${path}-wal`, { throwIfNoEntry: false })?.size ?? 0)
  } catch {
    return null
  }
}

function siteQueue(rt: Pick<SiteRuntime, 'ctx' | 'paths' | 'siteId'>) {
  const ctx = rt.ctx()
  return {
    databaseBytes: rt.paths.db === ':memory:' ? null : fileSize(rt.paths.db),
    lastRelease: lastRelease(ctx.db, rt.siteId),
    jobs: { counts: jobCounts(ctx.db, rt.siteId), oldestQueuedAt: oldestQueuedAt(ctx.db, rt.siteId), recentFailures: recentFailedJobs(ctx.db, rt.siteId) },
  }
}

function doorSiteRow(ctx: ServiceCtx, paths: SystemPaths) {
  const install = maybeInstallOf(ctx)
  return {
    id: ctx.siteId,
    slug: '',
    name: '',
    status: 'active',
    databaseBytes: paths.dbPath === ':memory:' ? null : fileSize(paths.dbPath),
    lastPublishedAt: install ? readLastPublishedAt(install, ctx.siteId) : null,
    lastRelease: lastRelease(ctx.db, ctx.siteId),
    jobs: { counts: jobCounts(ctx.db, ctx.siteId), oldestQueuedAt: oldestQueuedAt(ctx.db, ctx.siteId), recentFailures: recentFailedJobs(ctx.db, ctx.siteId) },
  }
}

export function systemStatus(ctx: ServiceCtx, paths: SystemPaths) {
  const install = maybeInstallOf(ctx)
  const ms = useMultisite()
  const listed = install ? listInstallSites(install) : []
  const sites = listed.length
    ? listed.map((site) => {
        try {
          const rt = ms?.pool.get({ id: site.id, slug: site.slug, storageRef: site.storageRef, status: site.status })
          const figures = rt ? siteQueue(rt) : { databaseBytes: null, lastRelease: null, jobs: { counts: [], oldestQueuedAt: null, recentFailures: [] } }
          return { id: site.id, slug: site.slug, name: site.name, status: site.status, lastPublishedAt: site.lastPublishedAt, ...figures }
        } catch {
          return { id: site.id, slug: site.slug, name: site.name, status: site.status, lastPublishedAt: site.lastPublishedAt, databaseBytes: null, lastRelease: null, jobs: { counts: [], oldestQueuedAt: null, recentFailures: [] } }
        }
      })
    : [doorSiteRow(ctx, paths)]
  const memory = process.memoryUsage()
  return {
    version: paths.version,
    node: process.version,
    uptimeSeconds: Math.round(process.uptime()),
    memoryRssBytes: memory.rss,
    disk: disk(paths.dataDir),
    databasePath: paths.dataDir === '.' && paths.dbPath === ':memory:' ? null : paths.dataDir,
    lastBackup: install ? lastBackupRun(install) : null,
    rootDomain: ms?.rootDomain ?? null,
    cloudflareZone: process.env.SITEBUILDER_CLOUDFLARE_ZONE_ID?.trim() || null,
    sites,
  }
}

/** Status for the running process: data directory, every site the pool can open. */
export function installSystemStatus(ctx: ServiceCtx) {
  const ms = useMultisite()
  if (ms) return systemStatus(ctx, { version: runningAppVersion(), dbPath: ms.dataRoot, dataDir: ms.dataRoot })
  const paths = systemPaths(ctx, () => ctx.paths?.db ?? ':memory:')
  return systemStatus(ctx, { version: runningAppVersion(), ...paths })
}
