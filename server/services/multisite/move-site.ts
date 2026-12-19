// Move site #1 from the legacy paths into sites/<id>/ on process start, before that file is opened for serving.
// The old database, media and releases stay on disk. A sibling sitebuilder.db.moved names the new file.
// The process never opens that marker, or the old file, once storage_ref is v2.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { stagePublicSiteInclude } from './edge'
import {
  contentStamp,
  copyMediaAndReleases,
  copyTree,
  integrityOf,
  openReadonly,
  sha256File,
  siteIdOf,
  snapshotDb,
  tableCounts,
  verifyStaging,
  verifyTree,
} from './move-copy'
import {
  dataRootOf,
  databaseToOpen,
  edgeDirOf,
  isSqliteFile,
  LAYOUT_KEY,
  legacyRows,
  markPublicSiteReady,
  markerPath,
  nginxSitesRoot,
  readLayout,
  stampOf,
  type LayoutMoved,
  type LegacyRow,
} from './move-open'
import { isSafeSiteId, legacySitePaths, v2SitePaths, type SitePaths } from './site-paths'

export {
  databaseToOpen,
  isSqliteFile,
  jobLanes,
  markPublicSiteReady,
  markerPath,
  publicSiteReady,
  resetPublicSiteReadyForTests,
} from './move-open'

export interface MoveHooks {
  /** Throw to simulate a copy that dies after the staging directory exists and before it is renamed. */
  afterStagingCopy?: (stagingDir: string) => void
  /** Runs after the copy, before integrity checks. Used to simulate a bad copy. */
  beforeVerify?: (stagingDir: string) => void
  /** Throw to simulate a crash after storage_ref flips and before the include is renamed into place. */
  afterFlip?: () => void
}

export interface MoveContext {
  install: Database.Database
  /** SITEBUILDER_DB_PATH. The pre-move file. Not opened for serving when the site has moved. */
  legacyDb: string
  env?: NodeJS.ProcessEnv
  now?: () => Date
  hooks?: MoveHooks
}

export interface MoveResult {
  openPath: string
  paths: SitePaths
  copied: boolean
  siteId: string | null
}

function log(msg: string, extra: Record<string, unknown> = {}): void {
  console.info(JSON.stringify({ level: 'info', msg, ...extra }))
}

function writeMarker(legacyDb: string, siteDb: string): void {
  const path = markerPath(legacyDb)
  const line = `${siteDb}\n`
  if (existsSync(path) && readFileSync(path, 'utf8') === line) return
  writeFileSync(path, line)
}

function sameInode(a: string, b: string): boolean {
  const left = statSync(a)
  const right = statSync(b)
  return left.dev === right.dev && left.ino === right.ino
}

function publicPaths(siteId: string, env: NodeJS.ProcessEnv): { current: string; media: string } {
  const root = join(nginxSitesRoot(env), siteId)
  return { current: join(root, 'current'), media: join(root, 'media') }
}

function flipStorage(install: Database.Database, siteId: string, layout: LayoutMoved, now: string): 'flipped' | 'already' {
  return install.transaction(() => {
    const changed = install.prepare("UPDATE sites SET storage_ref = 'v2' WHERE id = ? AND storage_ref = 'legacy'").run(siteId).changes
    if (changed === 0) {
      const ref = install.prepare('SELECT storage_ref FROM sites WHERE id = ?').pluck().get(siteId)
      if (ref !== 'v2') throw new Error(`Site ${siteId} did not flip to v2 (storage_ref is ${String(ref)}).`)
      return 'already' as const
    }
    const stored = { ...layout, verifiedStarts: layout.verifiedStarts ?? 1 }
    install.prepare('INSERT INTO install_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(LAYOUT_KEY, JSON.stringify(stored), now)
    return 'flipped' as const
  })()
}

function commitInclude(args: {
  install: Database.Database
  siteId: string
  legacyDb: string
  siteDb: string
  edgeDir: string
  env: NodeJS.ProcessEnv
  layout: LayoutMoved
  now: string
  hooks?: MoveHooks
}): void {
  const staged = stagePublicSiteInclude(args.edgeDir, publicPaths(args.siteId, args.env))
  const outcome = flipStorage(args.install, args.siteId, args.layout, args.now)
  log(outcome === 'flipped' ? 'v2 move: storage_ref flipped' : 'v2 move: storage_ref already v2', { siteId: args.siteId })
  args.hooks?.afterFlip?.()
  if (!staged.unchanged) renameSync(staged.tmp, staged.final)
  log('v2 move: public site include written', { path: staged.final })
  writeMarker(args.legacyDb, args.siteDb)
  noteOldFile(args.legacyDb, args.layout.sourceSha)
  markPublicSiteReady()
}

function noteOldFile(legacyDb: string, sourceSha: string): void {
  if (!isSqliteFile(legacyDb)) return
  const oldSha = sha256File(legacyDb)
  if (oldSha !== sourceSha) log('v2 move: old database left in place', { path: legacyDb })
}

function assertV2Healthy(path: string, siteId: string): { pages: number; stamp: string } {
  if (!existsSync(path)) throw new Error(`Site ${siteId} is v2 but ${path} is missing. The pre-move backup is the recovery. Not recreating it.`)
  const db = openReadonly(path)
  try {
    const integrity = integrityOf(db)
    if (integrity !== 'ok') throw new Error(`Site ${siteId} failed its integrity check (${integrity.slice(0, 120)}). The pre-move backup is the recovery. Not recreating it.`)
    const id = siteIdOf(db)
    if (id !== siteId) throw new Error(`Site ${siteId} database says it is ${id}. Not overwriting it.`)
    return { pages: tableCounts(db).pages ?? 0, stamp: contentStamp(db) }
  } finally {
    db.close()
  }
}

/**
 * Copy a legacy site into sites/<id>/, or finish a move that died after the copy.
 * Throws, having changed nothing that is live, when the backup or the copy does not verify.
 * A crash after the flip is finished on the next call without copying again.
 */
export function moveLegacySite(ctx: MoveContext): MoveResult {
  const env = ctx.env ?? process.env
  const now = ctx.now ?? (() => new Date())
  if (ctx.legacyDb === ':memory:') {
    markPublicSiteReady()
    return { openPath: ctx.legacyDb, paths: legacySitePaths(ctx.legacyDb, env), copied: false, siteId: null }
  }
  const dataRoot = dataRootOf(ctx.install, ctx.legacyDb, env)
  const rows = legacyRows(ctx.install)
  if (rows.length > 1) throw new Error(`This install has ${rows.length} legacy sites. The move needs exactly one.`)
  const layout = readLayout(ctx.install)
  if (rows.length === 0) return finishOrFresh(ctx, env, dataRoot, layout)
  return moveOne(ctx, env, now, dataRoot, rows[0]!)
}

function finishOrFresh(ctx: MoveContext, env: NodeJS.ProcessEnv, dataRoot: string, layout: LayoutMoved | null): MoveResult {
  if (layout?.siteId) {
    const paths = v2SitePaths(dataRoot, layout.siteId)
    assertV2Healthy(paths.db, layout.siteId)
    const passes = noteVerifiedStart(ctx.install, layout)
    finishMoved(ctx, dataRoot, { ...layout, verifiedStarts: passes })
    if (passes >= 2) {
      try {
        retireLegacyFiles(layout, dataRoot)
      } catch (err) {
        console.warn(JSON.stringify({ level: 'warn', msg: 'v2 move: could not remove old files', error: err instanceof Error ? err.message : String(err) }))
      }
    }
    const choice = databaseToOpen(ctx.install, ctx.legacyDb, env)
    return { openPath: choice.path, paths: choice.paths, copied: false, siteId: layout.siteId }
  }
  ensureV2PublicInclude(ctx.install, dataRoot, env)
  const choice = databaseToOpen(ctx.install, ctx.legacyDb, env)
  return { openPath: choice.path, paths: choice.paths, copied: false, siteId: null }
}

function noteVerifiedStart(install: Database.Database, layout: LayoutMoved): number {
  const next = (layout.verifiedStarts ?? 0) + 1
  const value = JSON.stringify({ ...layout, verifiedStarts: next })
  install.prepare('UPDATE install_settings SET value = ?, updated_at = ? WHERE key = ?').run(value, new Date().toISOString(), LAYOUT_KEY)
  return next
}

/** Write the public-site include for the only v2 site, so a fresh install is not left on the pre-move paths. */
export function ensureV2PublicInclude(install: Database.Database, dataRoot: string, env: NodeJS.ProcessEnv): void {
  const rows = install.prepare("SELECT id FROM sites WHERE status = 'active' AND storage_ref = 'v2' ORDER BY created_at, id").all() as { id: string }[]
  if (rows.length !== 1 || !isSafeSiteId(rows[0]!.id)) {
    markPublicSiteReady()
    return
  }
  const staged = stagePublicSiteInclude(edgeDirOf(dataRoot, env), publicPaths(rows[0]!.id, env))
  if (!staged.unchanged) renameSync(staged.tmp, staged.final)
  markPublicSiteReady()
}

function inside(path: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(path))
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith('/'))
}

function retireLegacyFiles(layout: LayoutMoved, dataRoot: string): void {
  const v2 = v2SitePaths(dataRoot, layout.siteId)
  const keep = [dataRoot, v2.root]
  if (layout.db && existsSync(layout.db) && isSqliteFile(layout.db) && !inside(layout.db, v2.root)) {
    if (layout.sourceSha && sha256File(layout.db) !== layout.sourceSha) {
      log('v2 move: old database differs from the copy, leaving it', { path: layout.db })
    } else {
      rmSync(layout.db, { force: true })
      for (const suffix of ['-wal', '-shm']) rmSync(layout.db + suffix, { force: true })
      log('v2 move: removed old database', { path: layout.db })
    }
  }
  retireDir(layout.media, keep)
  const sameRoot = layout.root && inside(layout.root, dataRoot) && inside(dataRoot, layout.root)
  if (sameRoot) {
    retireDir(join(layout.root, 'releases'), keep)
    const current = join(layout.root, 'current')
    if (safeLink(current)) rmSync(current, { force: true })
  } else {
    retireDir(layout.root, keep)
  }
}

function safeLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

function retireDir(dir: string, keep: string[]): void {
  if (!dir || !existsSync(dir)) return
  let real = dir
  try {
    real = realpathSync(dir)
  } catch {
    return
  }
  for (const parent of keep) {
    if (!parent || !existsSync(parent)) continue
    let parentReal = parent
    try {
      parentReal = realpathSync(parent)
    } catch {
      continue
    }
    // Do not delete the data root, the v2 tree, or a directory that contains either.
    if (real === parentReal || inside(parentReal, real)) return
  }
  // Empty it rather than remove it: compose mounts the old media and site directories, and a mount point cannot go.
  for (const name of readdirSync(real)) rmSync(join(real, name), { recursive: true, force: true })
  log('v2 move: removed old files', { path: real })
}

function moveOne(ctx: MoveContext, env: NodeJS.ProcessEnv, now: () => Date, dataRoot: string, row: LegacyRow): MoveResult {
  if (!isSafeSiteId(row.id)) throw new Error(`Site id "${row.id}" cannot be a directory name.`)
  const dest = v2SitePaths(dataRoot, row.id)
  const partial = join(dataRoot, 'sites', `${row.id}.partial`)
  if (existsSync(partial)) rmSync(partial, { recursive: true, force: true })
  const copied = !existsSync(dest.db)
  if (copied) copyWhenSqlite(ctx, env, now(), dataRoot, row, dest, partial)
  else adoptExisting(ctx, env, now(), dataRoot, row, dest)
  const choice = databaseToOpen(ctx.install, ctx.legacyDb, env)
  return { openPath: choice.path, paths: choice.paths, copied, siteId: row.id }
}

function copyWhenSqlite(ctx: MoveContext, env: NodeJS.ProcessEnv, now: Date, dataRoot: string, row: LegacyRow, dest: SitePaths, partial: string): void {
  if (!isSqliteFile(ctx.legacyDb)) throw new Error(`Refusing to open ${ctx.legacyDb} as a database. It is not a SQLite file.`)
  copySite(ctx, env, now, dataRoot, row, dest, partial)
}

function finishMoved(ctx: MoveContext, dataRoot: string, layout: LayoutMoved): void {
  const env = ctx.env ?? process.env
  const now = (ctx.now ?? (() => new Date()))().toISOString()
  const paths = v2SitePaths(dataRoot, layout.siteId)
  commitInclude({
    install: ctx.install,
    siteId: layout.siteId,
    legacyDb: ctx.legacyDb,
    siteDb: paths.db,
    edgeDir: edgeDirOf(dataRoot, env),
    env,
    layout,
    now,
    hooks: ctx.hooks,
  })
}

function adoptExisting(ctx: MoveContext, env: NodeJS.ProcessEnv, now: Date, dataRoot: string, row: LegacyRow, dest: SitePaths): void {
  if (!isSqliteFile(ctx.legacyDb)) throw new Error(`Refusing to open ${ctx.legacyDb} as a database. It is not a SQLite file.`)
  const fresh = assertV2Healthy(dest.db, row.id)
  const sourceStamp = readSourceStamp(ctx.legacyDb, row.id)
  if (fresh.pages !== sourceStamp.pages || fresh.stamp !== sourceStamp.stamp) {
    throw new Error(`Site ${row.id} already has ${dest.db}, and it does not match the legacy file. Leaving storage_ref as legacy. Not overwriting either file.`)
  }
  const legacy = legacySitePaths(ctx.legacyDb, env)
  const sourceSha = sha256File(ctx.legacyDb)
  commitInclude({
    install: ctx.install,
    siteId: row.id,
    legacyDb: ctx.legacyDb,
    siteDb: dest.db,
    edgeDir: edgeDirOf(dataRoot, env),
    env,
    layout: { siteId: row.id, stamp: stampOf(now), db: ctx.legacyDb, media: legacy.media, root: legacy.root, backup: '', sourceSha },
    now: now.toISOString(),
    hooks: ctx.hooks,
  })
}

function readSourceStamp(path: string, siteId: string): { pages: number; stamp: string } {
  const source = openReadonly(path)
  try {
    const integrity = integrityOf(source)
    if (integrity !== 'ok') throw new Error(`The legacy database failed its integrity check (${integrity.slice(0, 120)}).`)
    if (siteIdOf(source) !== siteId) throw new Error(`The legacy file holds site ${siteIdOf(source)}, but install.db is moving ${siteId}.`)
    return { pages: tableCounts(source).pages ?? 0, stamp: contentStamp(source) }
  } finally {
    source.close()
  }
}

function copySite(ctx: MoveContext, env: NodeJS.ProcessEnv, now: Date, dataRoot: string, row: LegacyRow, dest: SitePaths, partial: string): void {
  const legacy = legacySitePaths(ctx.legacyDb, env)
  const stamp = stampOf(now)
  const backupDir = join(dataRoot, `pre-v2-move-${stamp}`)
  if (existsSync(backupDir)) throw new Error(`The pre-move backup ${backupDir} already exists.`)
  mkdirSync(dirname(partial), { recursive: true })
  const source = new Database(ctx.legacyDb, { readonly: true, fileMustExist: true })
  let renamed = false
  let backupVerified = false
  try {
    const prepared = writeBackup(source, ctx, row, backupDir)
    copyTree(legacy, backupDir, row.id)
    verifyTree(legacy, backupDir, 'backup')
    backupVerified = true
    stageCopy(legacy, partial, backupDir)
    ctx.hooks?.afterStagingCopy?.(partial)
    ctx.hooks?.beforeVerify?.(partial)
    verifyStaging(legacy, partial, row.id, prepared.counts)
    if (sameInode(ctx.legacyDb, join(partial, 'site.db'))) throw new Error('The new site database is the same file as the old one.')
    log('v2 move: verified', { siteId: row.id, dir: partial })
    mkdirSync(dirname(dest.db), { recursive: true })
    renameSync(partial, dest.root)
    renamed = true
    commitInclude({
      install: ctx.install,
      siteId: row.id,
      legacyDb: ctx.legacyDb,
      siteDb: dest.db,
      edgeDir: edgeDirOf(dataRoot, env),
      env,
      layout: { siteId: row.id, stamp, db: ctx.legacyDb, media: legacy.media, root: legacy.root, backup: backupDir, sourceSha: prepared.sourceSha },
      now: now.toISOString(),
      hooks: ctx.hooks,
    })
  } catch (error) {
    if (!renamed && existsSync(partial)) rmSync(partial, { recursive: true, force: true })
    if (!backupVerified && existsSync(backupDir)) rmSync(backupDir, { recursive: true, force: true })
    throw error
  } finally {
    source.close()
  }
}

function writeBackup(source: Database.Database, ctx: MoveContext, row: LegacyRow, backupDir: string): { counts: Record<string, number>; sourceSha: string } {
  source.pragma('busy_timeout = 5000')
  ctx.install.pragma('wal_checkpoint(TRUNCATE)')
  const counts = tableCounts(source)
  const id = siteIdOf(source)
  if (id !== row.id) throw new Error(`The legacy file holds site ${id}, but install.db is moving ${row.id}.`)
  if (integrityOf(source) !== 'ok') throw new Error('The legacy database failed its integrity check. Nothing was copied.')
  mkdirSync(backupDir, { recursive: true, mode: 0o700 })
  log('v2 move: backup', { dir: backupDir, siteId: row.id })
  snapshotDb(ctx.install, join(backupDir, 'install.db'))
  snapshotDb(source, join(backupDir, 'site.db'))
  return { counts, sourceSha: sha256File(ctx.legacyDb) }
}

function stageCopy(legacy: SitePaths, partial: string, backupDir: string): void {
  mkdirSync(partial, { recursive: true })
  cpSync(join(backupDir, 'site.db'), join(partial, 'site.db'))
  copyMediaAndReleases(legacy, partial)
}
