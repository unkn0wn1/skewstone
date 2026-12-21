// Process-wide default site runtime and service context for Nitro routes.
// In demo mode the handle and paths come from the visitor's sandbox (AsyncLocalStorage).
import type { H3Event } from 'h3'
import type { DbHandle } from '../db/client'
import { createDefaultRegistry, type BlockRegistry } from '../../shared/blocks/registry'
import type { ServiceCtx } from '../services/context'
import { demoMode } from '../services/demo-mode'
import { currentSandbox } from '../services/demo-sandbox'
import { AppError } from '../services/errors'
import { legacySitePaths, mediaDirOf, setOpenedDbFile, type SitePaths } from '../services/multisite/site-paths'
import { openSiteRuntime, runtimeFromHandle, siteIdOfFile, type SiteRuntime } from '../services/site-runtime'

let handle: DbHandle | null = null
let defaultRuntime: SiteRuntime | null = null
let registry: BlockRegistry = createDefaultRegistry()
let path = ':memory:'

let openedPaths: SitePaths | null = null
let onlySite: (() => SiteRuntime | null) | null = null
let siteRuntimeLookup: ((siteId: string) => SiteRuntime | null) | null = null

/** The boot plugin registers this so a process with no site file of its own can still serve its one site. */
export function setOnlySiteLookup(next: (() => SiteRuntime | null) | null): void {
  onlySite = next
}

/** The boot plugin registers this so a plugin change can reach the runtime the pool already has open. */
export function setSiteRuntimeLookup(next: ((siteId: string) => SiteRuntime | null) | null): void {
  siteRuntimeLookup = next
}

export function setDbHandle(h: DbHandle, dbFile: string, paths?: SitePaths) {
  handle = h
  path = dbFile
  openedPaths = paths ?? null
  setOpenedDbFile(dbFile, paths)
  defaultRuntime = null
}

/**
 * The site file this process opened itself, or null. Does not ask the pool, so the pool can call it
 * without opening the same file twice.
 */
export function processRuntime(): SiteRuntime | null {
  if (defaultRuntime) return defaultRuntime
  if (!handle) return null
  // A moved site is opened on its v2 paths. runtimeFromHandle would still apply the legacy env paths.
  let rt: SiteRuntime | null
  if (openedPaths) {
    if (!siteIdOfFile(handle.db)) return null
    rt = openSiteRuntime(openedPaths, handle, { registry })
  } else {
    rt = runtimeFromHandle(handle, path, registry)
  }
  if (rt) defaultRuntime = rt
  return rt
}

/** The process site, or the only site in the pool when this process did not open a site file. */
export function tryDefaultRuntime(): SiteRuntime | null {
  return processRuntime() ?? onlySite?.() ?? null
}

/** A site database for plugin boot: the process file, or the only pooled site. */
export function pluginDatabase() {
  return tryDefaultRuntime()?.handle.db ?? null
}

function requireDefaultRuntime(): SiteRuntime {
  if (demoMode()) throw new AppError('not_set_up', 'The database is not open yet.')
  const rt = tryDefaultRuntime()
  if (!rt) {
    if (!handle) throw new AppError('not_set_up', 'The database is not open yet.')
    throw new AppError('not_set_up', 'This builder has not been set up yet. Run the seed or setup script.')
  }
  return rt
}

export function dbPath(): string {
  const sandbox = currentSandbox()
  if (sandbox) return sandbox.dbPath
  if (demoMode()) throw new AppError('not_set_up', 'Demo mode has no process-wide database.')
  return path
}

/** Where uploaded images and renditions live. Default: a "media" folder next to the database. */
export function mediaDir(ctx?: Pick<ServiceCtx, 'paths'>): string {
  return mediaDirOf(ctx)
}

/** Site root: `releases/` and the `current` symlink live here, next to the database by default. */
export function siteRoot(): string {
  const sandbox = currentSandbox()
  if (sandbox) return sandbox.sitePath
  if (demoMode()) throw new AppError('not_set_up', 'Demo mode has no process-wide site directory.')
  return (defaultRuntime?.paths ?? openedPaths ?? legacySitePaths(path)).root
}

function takeRegistry(rt: SiteRuntime, next: BlockRegistry, seen: Set<SiteRuntime>): void {
  if (seen.has(rt)) return
  seen.add(rt)
  rt.registry = next
}

function sameSite(rt: SiteRuntime | null, siteId?: string): rt is SiteRuntime {
  return !!rt && (!siteId || rt.siteId === siteId)
}

function writesDefault(siteId: string | undefined, pooled: SiteRuntime | null): boolean {
  if (!siteId) return true
  const defaultId = defaultRuntime?.siteId ?? pooled?.siteId
  return !defaultId || siteId === defaultId
}

/** Set a site's registry. Without a site id, or for the default site, it is also the process default. */
export function setBlockRegistry(next: BlockRegistry, siteId?: string) {
  const pooled = onlySite?.() ?? null
  const named = siteId ? siteRuntimeLookup?.(siteId) ?? null : null
  const seen = new Set<SiteRuntime>()
  if (writesDefault(siteId, pooled)) {
    registry = next
    if (sameSite(defaultRuntime, siteId)) takeRegistry(defaultRuntime, next, seen)
    if (sameSite(pooled, siteId)) takeRegistry(pooled, next, seen)
  }
  if (named) takeRegistry(named, next, seen)
  else if (siteId && sameSite(pooled, siteId)) takeRegistry(pooled, next, seen)
}

export function getBlockRegistry(): BlockRegistry {
  const sandbox = currentSandbox()
  if (sandbox?.plugins) return sandbox.plugins.registry
  return defaultRuntime?.registry ?? registry
}

export function getDbHandle(): DbHandle {
  const sandbox = currentSandbox()
  if (sandbox) return sandbox.handle
  if (demoMode()) throw new AppError('not_set_up', 'The database is not open yet.')
  if (!handle) throw new AppError('not_set_up', 'The database is not open yet.')
  return handle
}

/** Service context for the site on this request, or the legacy default site (ADR 0025 stage 2). */
export function useServiceCtx(event?: H3Event): ServiceCtx {
  const fromEvent = event?.context.site as SiteRuntime | undefined
  if (fromEvent) return fromEvent.ctx()
  const sandbox = currentSandbox()
  if (sandbox) {
    return {
      db: sandbox.handle.db,
      siteId: sandbox.siteId,
      registry: getBlockRegistry(),
      now: () => new Date(),
      paths: { db: sandbox.dbPath, media: sandbox.mediaPath, root: sandbox.sitePath },
    }
  }
  return requireDefaultRuntime().ctx()
}
