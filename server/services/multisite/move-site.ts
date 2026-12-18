// Move site #1 from the legacy paths into sites/<id>/ on process start, before that file is opened for serving.
// The old database, media and releases stay on disk. A sibling sitebuilder.db.moved names the new file.
// The process never opens that marker, or the old file, once storage_ref is v2.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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
    install.prepare('INSERT INTO install_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(LAYOUT_KEY, JSON.stringify(layout), now)
    return 'flipped' as const
  })()
}

async function commitInclude(args: {
  install: Database.Database
  siteId: string
  legacyDb: string
  siteDb: string
  edgeDir: string
  env: NodeJS.ProcessEnv
  layout: LayoutMoved
  now: string
  hooks?: MoveHooks
}): Promise<void> {
  const staged = stagePublicSiteInclude(args.edgeDir, publicPaths(args.siteId, args.env))
  const outcome = flipStorage(args.install, args.siteId, args.layout, args.now)
  log(outcome === 'flipped' ? 'v2 move: storage_ref flipped' : 'v2 move: storage_ref already v2', { siteId: args.siteId })
  args.hooks?.afterFlip?.()
  if (!staged.unchanged) renameSync(staged.tmp, staged.final)
  log('v2 move: public site include written', { path: staged.final })
  writeMarker(args.legacyDb, args.siteDb)
  await noteOldFile(args.legacyDb, args.layout.sourceSha)
  markPublicSiteReady()
}

async function noteOldFile(legacyDb: string, sourceSha: string): Promise<void> {
  if (!isSqliteFile(legacyDb)) return
  const oldSha = await sha256File(legacyDb)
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
export async function moveLegacySite(ctx: MoveContext): Promise<MoveResult> {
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

async function finishOrFresh(ctx: MoveContext, env: NodeJS.ProcessEnv, dataRoot: string, layout: LayoutMoved | null): Promise<MoveResult> {
  if (layout?.siteId) {
    const paths = v2SitePaths(dataRoot, layout.siteId)
    assertV2Healthy(paths.db, layout.siteId)
    await finishMoved(ctx, dataRoot, layout)
    const choice = databaseToOpen(ctx.install, ctx.legacyDb, env)
    return { openPath: choice.path, paths: choice.paths, copied: false, siteId: layout.siteId }
  }
  markPublicSiteReady()
  const choice = databaseToOpen(ctx.install, ctx.legacyDb, env)
  return { openPath: choice.path, paths: choice.paths, copied: false, siteId: null }
}

async function moveOne(ctx: MoveContext, env: NodeJS.ProcessEnv, now: () => Date, dataRoot: string, row: LegacyRow): Promise<MoveResult> {
  if (!isSafeSiteId(row.id)) throw new Error(`Site id "${row.id}" cannot be a directory name.`)
  const dest = v2SitePaths(dataRoot, row.id)
  const partial = join(dataRoot, 'sites', `${row.id}.partial`)
  if (existsSync(partial)) rmSync(partial, { recursive: true, force: true })
  const copied = !existsSync(dest.db)
  if (copied) await copyWhenSqlite(ctx, env, now(), dataRoot, row, dest, partial)
  else await adoptExisting(ctx, env, now(), dataRoot, row, dest)
  const choice = databaseToOpen(ctx.install, ctx.legacyDb, env)
  return { openPath: choice.path, paths: choice.paths, copied, siteId: row.id }
}

async function copyWhenSqlite(ctx: MoveContext, env: NodeJS.ProcessEnv, now: Date, dataRoot: string, row: LegacyRow, dest: SitePaths, partial: string): Promise<void> {
  if (!isSqliteFile(ctx.legacyDb)) throw new Error(`Refusing to open ${ctx.legacyDb} as a database. It is not a SQLite file.`)
  await copySite(ctx, env, now, dataRoot, row, dest, partial)
}

async function finishMoved(ctx: MoveContext, dataRoot: string, layout: LayoutMoved): Promise<void> {
  const env = ctx.env ?? process.env
  const now = (ctx.now ?? (() => new Date()))().toISOString()
  const paths = v2SitePaths(dataRoot, layout.siteId)
  await commitInclude({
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

async function adoptExisting(ctx: MoveContext, env: NodeJS.ProcessEnv, now: Date, dataRoot: string, row: LegacyRow, dest: SitePaths): Promise<void> {
  if (!isSqliteFile(ctx.legacyDb)) throw new Error(`Refusing to open ${ctx.legacyDb} as a database. It is not a SQLite file.`)
  const fresh = assertV2Healthy(dest.db, row.id)
  const sourceStamp = readSourceStamp(ctx.legacyDb, row.id)
  if (fresh.pages !== sourceStamp.pages || fresh.stamp !== sourceStamp.stamp) {
    throw new Error(`Site ${row.id} already has ${dest.db}, and it does not match the legacy file. Leaving storage_ref as legacy. Not overwriting either file.`)
  }
  const legacy = legacySitePaths(ctx.legacyDb, env)
  const sourceSha = await sha256File(ctx.legacyDb)
  await commitInclude({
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

async function copySite(ctx: MoveContext, env: NodeJS.ProcessEnv, now: Date, dataRoot: string, row: LegacyRow, dest: SitePaths, partial: string): Promise<void> {
  const legacy = legacySitePaths(ctx.legacyDb, env)
  const stamp = stampOf(now)
  const backupDir = join(dataRoot, `pre-v2-move-${stamp}`)
  if (existsSync(backupDir)) throw new Error(`The pre-move backup ${backupDir} already exists.`)
  const source = new Database(ctx.legacyDb, { readonly: true, fileMustExist: true })
  let renamed = false
  let backupVerified = false
  try {
    const prepared = await writeBackup(source, ctx, row, backupDir)
    await copyTree(legacy, backupDir, row.id)
    await verifyTree(legacy, backupDir, 'backup')
    backupVerified = true
    stageCopy(legacy, partial, backupDir)
    ctx.hooks?.afterStagingCopy?.(partial)
    ctx.hooks?.beforeVerify?.(partial)
    await verifyStaging(legacy, partial, row.id, prepared.counts)
    if (sameInode(ctx.legacyDb, join(partial, 'site.db'))) throw new Error('The new site database is the same file as the old one.')
    log('v2 move: verified', { siteId: row.id, dir: partial })
    mkdirSync(dirname(dest.db), { recursive: true })
    renameSync(partial, dest.root)
    renamed = true
    await commitInclude({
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

async function writeBackup(source: Database.Database, ctx: MoveContext, row: LegacyRow, backupDir: string): Promise<{ counts: Record<string, number>; sourceSha: string }> {
  source.pragma('busy_timeout = 5000')
  ctx.install.pragma('wal_checkpoint(TRUNCATE)')
  const counts = tableCounts(source)
  const id = siteIdOf(source)
  if (id !== row.id) throw new Error(`The legacy file holds site ${id}, but install.db is moving ${row.id}.`)
  if (integrityOf(source) !== 'ok') throw new Error('The legacy database failed its integrity check. Nothing was copied.')
  mkdirSync(backupDir, { recursive: true, mode: 0o700 })
  log('v2 move: backup', { dir: backupDir, siteId: row.id })
  await snapshotDb(ctx.install, join(backupDir, 'install.db'))
  await snapshotDb(source, join(backupDir, 'site.db'))
  return { counts, sourceSha: await sha256File(ctx.legacyDb) }
}

function stageCopy(legacy: SitePaths, partial: string, backupDir: string): void {
  mkdirSync(partial, { recursive: true })
  cpSync(join(backupDir, 'site.db'), join(partial, 'site.db'))
  copyMediaAndReleases(legacy, partial)
}
