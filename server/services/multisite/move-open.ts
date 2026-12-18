// Which file this process serves after the v2 move. A marker is never returned as a database path.
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type Database from 'better-sqlite3'
import { isSafeSiteId, legacySitePaths, v2SitePaths, type SitePaths } from './site-paths'

export const LAYOUT_KEY = 'layout_moved'

export interface LayoutMoved {
  siteId: string
  stamp: string
  db: string
  media: string
  root: string
  backup: string
  sourceSha: string
  /** How many starts have seen a good integrity check since the move. The old files go on the second. */
  verifiedStarts?: number
}

export interface LegacyRow { id: string; slug: string; status: string }

let includeReady = false

/** True once the public-site include points at the tree a publish would write, or there is no moved site yet. */
export function publicSiteReady(): boolean {
  return includeReady
}

export function markPublicSiteReady(): void {
  includeReady = true
}

/** Test hook. Production start begins with publishing held. */
export function resetPublicSiteReadyForTests(): void {
  includeReady = false
}

/** Publish stays queued until the include is in place. Other lanes still run. */
export function jobLanes(): Array<'publish' | 'media' | 'light'> | undefined {
  return includeReady ? undefined : ['media', 'light']
}

export const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')

export function markerPath(legacyDb: string): string {
  return `${legacyDb}.moved`
}

/** The first 16 bytes of a SQLite file. A marker, or any other text, is not one. */
export function isSqliteFile(path: string): boolean {
  if (!existsSync(path)) return false
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return false
  }
  try {
    const buf = Buffer.alloc(16)
    const n = readSync(fd, buf, 0, 16, 0)
    return n >= 16 && buf.subarray(0, 15).toString('utf8') === 'SQLite format 3' && buf[15] === 0
  } finally {
    closeSync(fd)
  }
}

export function dataRootOf(install: Database.Database, legacyDb: string, env: NodeJS.ProcessEnv): string {
  if (env.SITEBUILDER_SITES_DATA_ROOT) return env.SITEBUILDER_SITES_DATA_ROOT
  if (install.name && install.name !== ':memory:') return dirname(install.name)
  return dirname(legacyDb)
}

export function edgeDirOf(dataRoot: string, env: NodeJS.ProcessEnv): string {
  return env.SITEBUILDER_EDGE_DIR ?? join(dataRoot, 'edge')
}

export function nginxSitesRoot(env: NodeJS.ProcessEnv): string {
  return env.SITEBUILDER_EDGE_SITES_ROOT ?? '/var/lib/sitebuilder/sites'
}

export function legacyRows(install: Database.Database): LegacyRow[] {
  return install.prepare("SELECT id, slug, status FROM sites WHERE storage_ref = 'legacy' AND status != 'deleted' ORDER BY created_at, id").all() as LegacyRow[]
}

export function readLayout(install: Database.Database): LayoutMoved | null {
  const raw = install.prepare('SELECT value FROM install_settings WHERE key = ?').pluck().get(LAYOUT_KEY) as string | undefined
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as LayoutMoved
    if (!parsed || typeof parsed.siteId !== 'string') return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Which file this process serves. A marker, a missing legacy file, or a v2 row opens sites/<id>/site.db.
 * The marker path itself is never returned.
 */
export function databaseToOpen(install: Database.Database, legacyDb: string, env: NodeJS.ProcessEnv = process.env): { path: string; paths: SitePaths } {
  if (legacyDb === ':memory:') return { path: legacyDb, paths: legacySitePaths(legacyDb, env) }
  const dataRoot = dataRootOf(install, legacyDb, env)
  const rows = legacyRows(install)
  if (rows.length > 1) throw new Error(`This install has ${rows.length} legacy sites. The move needs exactly one.`)
  if (rows.length === 1) return legacyChoice(legacyDb, env)
  return movedChoice(install, legacyDb, dataRoot, env)
}

function legacyChoice(legacyDb: string, env: NodeJS.ProcessEnv): { path: string; paths: SitePaths } {
  if (existsSync(legacyDb) && !isSqliteFile(legacyDb)) {
    throw new Error(`Refusing to open ${legacyDb} as a database. It is not a SQLite file.`)
  }
  return { path: legacyDb, paths: legacySitePaths(legacyDb, env) }
}

function movedChoice(install: Database.Database, legacyDb: string, dataRoot: string, env: NodeJS.ProcessEnv): { path: string; paths: SitePaths } {
  const layout = readLayout(install)
  const siteId = layout?.siteId && isSafeSiteId(layout.siteId) ? layout.siteId : null
  if (siteId) return v2Choice(dataRoot, siteId)
  const marker = readMarkerTarget(legacyDb)
  if (marker && isSqliteFile(marker)) {
    const id = siteIdFromDbPath(dataRoot, marker)
    if (id) return { path: marker, paths: v2SitePaths(dataRoot, id) }
  }
  return legacyChoice(legacyDb, env)
}

function v2Choice(dataRoot: string, siteId: string): { path: string; paths: SitePaths } {
  const paths = v2SitePaths(dataRoot, siteId)
  if (!existsSync(paths.db) || !isSqliteFile(paths.db)) {
    throw new Error(`Site ${siteId} is recorded as moved but ${paths.db} is missing or not a database. The pre-move backup is the recovery. Not recreating it.`)
  }
  return { path: paths.db, paths }
}

function readMarkerTarget(legacyDb: string): string | null {
  const path = markerPath(legacyDb)
  if (!existsSync(path)) return markerInside(legacyDb)
  const line = readFileSync(path, 'utf8').trim()
  return line.startsWith('/') ? line : null
}

function markerInside(legacyDb: string): string | null {
  if (!existsSync(legacyDb) || isSqliteFile(legacyDb)) return null
  const line = readFileSync(legacyDb, 'utf8').trim()
  if (line.startsWith('/') && !line.includes('\n')) return line
  return null
}

function siteIdFromDbPath(dataRoot: string, dbPath: string): string | null {
  const parent = dirname(dbPath)
  const id = parent.slice(join(dataRoot, 'sites').length + 1)
  if (!isSafeSiteId(id)) return null
  if (v2SitePaths(dataRoot, id).db !== dbPath) return null
  return id
}
