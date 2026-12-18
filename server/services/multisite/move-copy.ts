// Copy and check the bytes of a legacy site. The live files are only read.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import Database from 'better-sqlite3'
import { isSqliteFile } from './move-open'
import type { SitePaths } from './site-paths'

const COUNT_TABLES = ['sites', 'pages', 'media', 'users', 'jobs', 'plugins', 'sessions'] as const
const RELEASE_MAPS = ['redirects.map', 'redirect-status.map', 'cache-tags.map', 'csp.map']

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const input = createReadStream(path)
    input.on('error', reject)
    input.on('data', (chunk) => hash.update(chunk))
    input.on('end', () => resolve(hash.digest('hex')))
  })
}

function regularFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  const walk = (d: string) => {
    for (const name of readdirSync(d, { withFileTypes: true })) {
      const path = join(d, name.name)
      if (name.isSymbolicLink()) continue
      if (name.isDirectory()) walk(path)
      else if (name.isFile()) out.push(path)
    }
  }
  walk(dir)
  return out.sort()
}

async function fileRecord(root: string, path: string): Promise<{ rel: string; size: number; sha: string }> {
  const st = statSync(path)
  return { rel: relative(root, path), size: st.size, sha: await sha256File(path) }
}

export function tableCounts(db: Database.Database): Record<string, number> {
  const have = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all() as string[])
  const out: Record<string, number> = {}
  for (const table of COUNT_TABLES) {
    if (!have.has(table)) continue
    out[table] = Number(db.prepare(`SELECT count(*) FROM "${table}"`).pluck().get())
  }
  return out
}

export function integrityOf(db: Database.Database): string {
  const rows = db.pragma('integrity_check') as Array<{ integrity_check: string }>
  return rows.map((r) => r.integrity_check).join('\n')
}

export function siteIdOf(db: Database.Database): string {
  const ids = db.prepare('SELECT id FROM sites ORDER BY created_at, id').pluck().all() as string[]
  if (ids.length !== 1) throw new Error(`Expected one site in the database, found ${ids.length}.`)
  return String(ids[0])
}

/** Pages and media ids, so a restored legacy file that is not the copied tree stops the next start. */
export function contentStamp(db: Database.Database): string {
  const have = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all() as string[])
  const pages = have.has('pages') ? db.prepare('SELECT id, title, path FROM pages ORDER BY id').all() : []
  const media = have.has('media') ? db.prepare('SELECT id FROM media ORDER BY id').all() : []
  return createHash('sha256').update(JSON.stringify({ pages, media })).digest('hex')
}

function countsMatch(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) if (a[key] !== b[key]) return false
  return true
}

export function openReadonly(path: string): Database.Database {
  if (!isSqliteFile(path)) throw new Error(`Refusing to open ${path} as a database. It is not a SQLite file.`)
  return new Database(path, { readonly: true, fileMustExist: true })
}

function assertCurrentLink(root: string): string | null {
  const current = join(root, 'current')
  let st: ReturnType<typeof lstatSync>
  try {
    st = lstatSync(current)
  } catch {
    return null
  }
  if (!st.isSymbolicLink()) throw new Error('current must be a relative symlink.')
  const link = readlinkSync(current)
  if (link.startsWith('/') || link.split(/[/\\]/).includes('..')) throw new Error('current must stay inside the site directory.')
  const resolved = realpathSync(current)
  const rootReal = realpathSync(root)
  if (resolved !== rootReal && !resolved.startsWith(rootReal + sep)) throw new Error('current points outside the site directory.')
  return link
}

function releaseDirs(root: string, link: string): string[] {
  const live = link.split(/[/\\]/).filter(Boolean).pop()
  if (!live) throw new Error('current has no release name.')
  const releases = join(root, 'releases')
  if (!existsSync(join(releases, live))) throw new Error(`current points at a release that is not there (${live}).`)
  const others = existsSync(releases)
    ? readdirSync(releases)
        .filter((name) => name !== live && isDir(join(releases, name)))
        .map((name) => ({ name, mtime: lstatSync(join(releases, name)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime)
    : []
  const prev = others[0]?.name
  return prev ? [live, prev] : [live]
}

function isDir(path: string): boolean {
  try {
    return lstatSync(path).isDirectory()
  } catch {
    return false
  }
}

function ensureMaps(dir: string): void {
  for (const name of RELEASE_MAPS) {
    if (!existsSync(join(dir, name))) throw new Error(`The release is missing ${name}, so nginx would not load the public site include.`)
  }
}

function writeBootstrapRelease(root: string): void {
  const dir = join(root, 'releases', '.bootstrap')
  mkdirSync(dir, { recursive: true })
  for (const name of RELEASE_MAPS) {
    const path = join(dir, name)
    if (!existsSync(path)) writeFileSync(path, '')
  }
  const current = join(root, 'current')
  if (!existsSync(current)) symlinkSync(join('releases', '.bootstrap'), current)
}

export async function snapshotDb(from: Database.Database, to: string): Promise<void> {
  await from.backup(to)
  const copy = new Database(to)
  try {
    copy.pragma('journal_mode = DELETE')
  } finally {
    copy.close()
  }
  for (const suffix of ['-wal', '-shm']) {
    if (existsSync(to + suffix)) throw new Error(`The snapshot left a ${suffix} file beside ${to}.`)
  }
}

export async function copyTree(legacy: SitePaths, backupDir: string, siteId: string): Promise<void> {
  copyMediaAndReleases(legacy, backupDir)
  const link = assertCurrentLink(backupDir)
  const lines = [`site_id ${siteId}`, `current ${link ?? ''}`]
  const files = [join(backupDir, 'install.db'), join(backupDir, 'site.db'), ...regularFiles(join(backupDir, 'media')), ...regularFiles(join(backupDir, 'releases'))]
  for (const path of files) {
    if (!existsSync(path)) continue
    const rec = await fileRecord(backupDir, path)
    lines.push(`${rec.rel} ${rec.size} ${rec.sha}`)
  }
  writeFileSync(join(backupDir, 'MANIFEST.txt'), `${lines.join('\n')}\n`)
}

export function copyMediaAndReleases(legacy: SitePaths, destRoot: string): void {
  cpDir(join(legacy.media, 'originals'), join(destRoot, 'media', 'originals'))
  cpDir(join(legacy.media, 'renditions'), join(destRoot, 'media', 'renditions'))
  const link = assertCurrentLink(legacy.root)
  if (!link) {
    writeBootstrapRelease(destRoot)
    return
  }
  for (const name of releaseDirs(legacy.root, link)) {
    cpSync(join(legacy.root, 'releases', name), join(destRoot, 'releases', name), { recursive: true, verbatimSymlinks: true })
  }
  const current = join(destRoot, 'current')
  if (existsSync(current)) rmSync(current)
  symlinkSync(link, current)
}

function cpDir(src: string, dest: string): void {
  if (!existsSync(src)) return
  mkdirSync(dirname(dest), { recursive: true })
  cpSync(src, dest, { recursive: true, verbatimSymlinks: true })
}

export async function verifyTree(legacy: SitePaths, backupDir: string, label: string): Promise<void> {
  const recorded = manifestRows(readFileSync(join(backupDir, 'MANIFEST.txt'), 'utf8'))
  await sameFiles(join(legacy.media, 'originals'), join(backupDir, 'media', 'originals'))
  const sourceLink = assertCurrentLink(legacy.root)
  if (sourceLink) {
    for (const name of releaseDirs(legacy.root, sourceLink)) await sameFiles(join(legacy.root, 'releases', name), join(backupDir, 'releases', name))
  }
  for (const [rel, row] of recorded) {
    const path = join(backupDir, rel)
    if (!existsSync(path)) throw new Error(`The ${label} is missing ${rel}. Nothing live was changed.`)
    const got = await fileRecord(backupDir, path)
    if (got.size !== row.size || got.sha !== row.sha) throw new Error(`The ${label} checksum for ${rel} does not match what was written. Nothing live was changed.`)
  }
  const db = openReadonly(join(backupDir, 'site.db'))
  try {
    if (integrityOf(db) !== 'ok') throw new Error(`The ${label} database failed its integrity check. Nothing live was changed.`)
  } finally {
    db.close()
  }
}

function manifestRows(manifest: string): Map<string, { size: number; sha: string }> {
  const recorded = new Map<string, { size: number; sha: string }>()
  for (const line of manifest.split('\n')) {
    const match = /^(\S+) (\d+) ([a-f0-9]{64})$/.exec(line)
    if (!match) continue
    recorded.set(match[1]!, { size: Number(match[2]), sha: match[3]! })
  }
  return recorded
}

export async function verifyStaging(legacy: SitePaths, staging: string, siteId: string, counts: Record<string, number>): Promise<void> {
  const db = openReadonly(join(staging, 'site.db'))
  try {
    const integrity = integrityOf(db)
    if (integrity !== 'ok') throw new Error(`The copied database failed its integrity check (${integrity.slice(0, 120)}).`)
    if (!countsMatch(counts, tableCounts(db))) throw new Error('The copied database row counts do not match the source.')
    if (siteIdOf(db) !== siteId) throw new Error('The copied database holds a different site id.')
  } finally {
    db.close()
  }
  await sameFiles(join(legacy.media, 'originals'), join(staging, 'media', 'originals'))
  const link = assertCurrentLink(staging)
  if (!link) throw new Error('The copied site has no current symlink.')
  const sourceLink = assertCurrentLink(legacy.root)
  if (sourceLink && link !== sourceLink) throw new Error('The copied current symlink does not match the source.')
  const liveName = link.split(/[/\\]/).filter(Boolean).pop()!
  ensureMaps(join(staging, 'releases', liveName))
  if (sourceLink) {
    for (const name of releaseDirs(staging, link)) await sameFiles(join(legacy.root, 'releases', name), join(staging, 'releases', name))
  }
}

async function sameFiles(source: string, dest: string): Promise<void> {
  const from = regularFiles(source)
  const to = new Set(regularFiles(dest).map((path) => relative(dest, path)))
  if (from.length !== to.size) throw new Error(`Copied file count for ${relative(dirname(source), source) || source} does not match the source.`)
  for (const path of from) {
    const rel = relative(source, path)
    if (!to.has(rel)) throw new Error(`Copied tree is missing ${rel}.`)
    const left = await fileRecord(source, path)
    const right = await fileRecord(dest, join(dest, rel))
    if (left.size !== right.size || left.sha !== right.sha) throw new Error(`Copied file ${rel} does not match the source.`)
  }
}
