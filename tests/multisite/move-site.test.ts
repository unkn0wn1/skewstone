// The move of site #1 into sites/<id>/: copy, verify, flip, and the boots that must not open the old file.
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { runBackup, type BackupSource } from '../../server/services/backup'
import { restoreBackup } from '../../server/services/backup-restore'
import { enqueueJob, runJobsOnce } from '../../server/services/jobs'
import { openProcessDatabase, syncLegacySite } from '../../server/services/install-db'
import { renderPublicSiteConf } from '../../server/services/multisite/edge'
import { importClassicSite } from '../../server/services/multisite/phase1'
import {
  isSqliteFile,
  jobLanes,
  markerPath,
  markPublicSiteReady,
  moveLegacySite,
  resetPublicSiteReadyForTests,
  type MoveContext,
} from '../../server/services/multisite/move-site'
import { legacySitePaths } from '../../server/services/multisite/site-paths'
import { singleSiteFixture, type SiteFixture } from './fixture'

const dirs: string[] = []
afterEach(() => {
  resetPublicSiteReadyForTests()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function keep(dir: string): string {
  dirs.push(dir)
  return dir
}

function sha(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function release(dir: string, body: string): void {
  const name = '2026-12-01T00-00-00Z'
  const rel = join(dir, 'releases', name)
  mkdirSync(rel, { recursive: true })
  writeFileSync(join(rel, 'index.html'), body)
  for (const map of ['redirects.map', 'redirect-status.map', 'cache-tags.map', 'csp.map']) writeFileSync(join(rel, map), `# ${map}\n`)
  symlinkSync(join('releases', name), join(dir, 'current'))
  mkdirSync(join(dir, 'media', 'originals'), { recursive: true })
  mkdirSync(join(dir, 'media', 'renditions'), { recursive: true })
  writeFileSync(join(dir, 'media', 'originals', 'photo.jpg'), 'original-bytes')
  writeFileSync(join(dir, 'media', 'renditions', 'photo.webp'), 'rendition-bytes')
}

function prepare(extra?: (f: SiteFixture) => void): { f: SiteFixture; env: NodeJS.ProcessEnv; body: string } {
  const f = singleSiteFixture()
  keep(f.dir)
  const body = '<h1>Give food</h1>'
  release(f.dir, body)
  extra?.(f)
  syncLegacySite(f.handle.sqlite, f.install)
  f.handle.sqlite.pragma('wal_checkpoint(TRUNCATE)')
  f.handle.sqlite.close()
  const env: NodeJS.ProcessEnv = {
    SITEBUILDER_EDGE_DIR: join(f.dir, 'edge'),
    SITEBUILDER_EDGE_SITES_ROOT: join(f.dir, 'sites'),
  }
  return { f, env, body }
}

function ctx(f: SiteFixture, env: NodeJS.ProcessEnv, hooks?: MoveContext['hooks']): MoveContext {
  return { install: f.install, legacyDb: f.path, env, now: () => new Date('2026-12-18T10:00:00Z'), hooks }
}

function legacySource(f: SiteFixture, paths: ReturnType<typeof legacySitePaths>): BackupSource[] {
  const row = f.install.prepare('SELECT id, slug, name, status FROM sites WHERE id = ?').get(f.ctx.siteId) as { id: string; slug: string; name: string; status: string }
  return [{ ...row, storageRef: 'legacy', paths }]
}

function storageRef(f: SiteFixture, id: string): string {
  return String(f.install.prepare('SELECT storage_ref FROM sites WHERE id = ?').pluck().get(id))
}

function backups(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.startsWith('pre-v2-move-'))
}

describe('move site #1 into the v2 layout', () => {
  it('copies the file, media and release, flips storage_ref, and a second run copies nothing', async () => {
    const { f, env, body } = prepare()
    const id = f.ctx.siteId
    const before = sha(f.path)
    const first = await moveLegacySite(ctx(f, env))
    const v2 = join(f.dir, 'sites', id, 'site.db')
    expect(first.copied).toBe(true)
    expect(first.openPath).toBe(v2)
    expect(storageRef(f, id)).toBe('v2')
    expect(readFileSync(join(f.dir, 'sites', id, 'current', 'index.html'), 'utf8')).toBe(body)
    expect(sha(join(f.dir, 'sites', id, 'media', 'originals', 'photo.jpg'))).toBe(sha(join(f.dir, 'media', 'originals', 'photo.jpg')))
    expect(readFileSync(markerPath(f.path), 'utf8').trim()).toBe(v2)
    expect(isSqliteFile(f.path)).toBe(true)
    const include = readFileSync(join(f.dir, 'edge', 'public-site.conf'), 'utf8')
    expect(include).toContain(`root ${join(f.dir, 'sites', id, 'current')};`)
    expect(include).toContain(`alias ${join(f.dir, 'sites', id, 'media')}/renditions/;`)
    expect(backups(f.dir)).toEqual(['pre-v2-move-20261218T100000Z'])
    const ino = statSync(v2).ino
    const second = await moveLegacySite(ctx(f, env))
    expect(second.copied).toBe(false)
    expect(statSync(v2).ino).toBe(ino)
    expect(backups(f.dir)).toHaveLength(1)
    expect(before).toMatch(/^[0-9a-f]{64}$/)
    expect(existsSync(f.path)).toBe(false)
    expect(existsSync(markerPath(f.path))).toBe(true)
  })

  it('opens the v2 file on the next start and serves the same pages', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    await moveLegacySite(ctx(f, env))
    const opened = openProcessDatabase(f.install, f.path, loadMigrationsFromDir(), env)
    try {
      expect(opened.handle.sqlite.name).toBe(join(f.dir, 'sites', id, 'site.db'))
      expect(opened.handle.sqlite.name).not.toBe(f.path)
      const pages = opened.handle.sqlite.prepare('SELECT title FROM pages ORDER BY id').pluck().all()
      expect(pages).toEqual(['Give food'])
      expect(readFileSync(join(opened.paths.root, 'current', 'index.html'), 'utf8')).toContain('Give food')
      importClassicSite(opened.handle.sqlite, f.install)
      expect(storageRef(f, id)).toBe('v2')
    } finally {
      opened.handle.sqlite.close()
    }
  })

  it('does not open the marker as SQLite', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    await moveLegacySite(ctx(f, env))
    const v2 = join(f.dir, 'sites', id, 'site.db')
    writeFileSync(f.path, 'not a database\n')
    rmSync(markerPath(f.path))
    const opened = openProcessDatabase(f.install, f.path, loadMigrationsFromDir(), env)
    try {
      expect(isSqliteFile(f.path)).toBe(false)
      expect(opened.handle.sqlite.name).toBe(v2)
      expect(opened.handle.sqlite.prepare('SELECT title FROM pages').pluck().get()).toBe('Give food')
    } finally {
      opened.handle.sqlite.close()
    }
    f.install.prepare("DELETE FROM install_settings WHERE key = 'layout_moved'").run()
    writeFileSync(f.path, `${v2}\n`)
    const fromMarker = openProcessDatabase(f.install, f.path, loadMigrationsFromDir(), env)
    try {
      expect(fromMarker.handle.sqlite.name).toBe(v2)
    } finally {
      fromMarker.handle.sqlite.close()
    }
  })

  it('a crash after the flip and before the include rename does not copy again', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    const v2 = join(f.dir, 'sites', id, 'site.db')
    expect(() => moveLegacySite(ctx(f, env, { afterFlip() { throw new Error('killed') } }))).toThrow('killed')
    expect(storageRef(f, id)).toBe('v2')
    expect(statSync(v2).isFile()).toBe(true)
    expect(readdirSync(join(f.dir, 'edge')).some((name) => name === 'public-site.conf')).toBe(false)
    const ino = statSync(v2).ino
    expect(backups(f.dir)).toHaveLength(1)
    const second = await moveLegacySite(ctx(f, env))
    expect(second.copied).toBe(false)
    expect(statSync(v2).ino).toBe(ino)
    expect(backups(f.dir)).toHaveLength(1)
    expect(readFileSync(join(f.dir, 'edge', 'public-site.conf'), 'utf8')).toContain(`root ${join(f.dir, 'sites', id, 'current')};`)
  })

  it('a thrown copy leaves the source byte for byte and removes the partial directory', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    const before = {
      db: sha(f.path),
      photo: sha(join(f.dir, 'media', 'originals', 'photo.jpg')),
      html: sha(join(f.dir, 'releases', '2026-12-01T00-00-00Z', 'index.html')),
    }
    expect(() => moveLegacySite(ctx(f, env, { afterStagingCopy() { throw new Error('disk full') } }))).toThrow('disk full')
    expect(storageRef(f, id)).toBe('legacy')
    expect(sha(f.path)).toBe(before.db)
    expect(sha(join(f.dir, 'media', 'originals', 'photo.jpg'))).toBe(before.photo)
    expect(sha(join(f.dir, 'releases', '2026-12-01T00-00-00Z', 'index.html'))).toBe(before.html)
    expect(readdirSync(join(f.dir, 'sites')).some((name) => name.endsWith('.partial'))).toBe(false)
    expect(readdirSync(join(f.dir, 'sites')).filter((name) => name.startsWith('site_'))).toEqual([])
  })

  it('an integrity failure leaves storage_ref legacy and removes the partial directory', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    expect(() => moveLegacySite(ctx(f, env, { beforeVerify(staging) { writeFileSync(join(staging, 'site.db'), 'garbage') } }))).toThrow(/integrity|not a SQLite|not a database/i)
    expect(storageRef(f, id)).toBe('legacy')
    expect(readdirSync(join(f.dir, 'sites')).some((name) => name.endsWith('.partial'))).toBe(false)
  })

  it('moves only the legacy site when a v2 neighbour is already there', async () => {
    const { f, env } = prepare((fixture) => {
      const other = 'site_NEIGHBOUR01'
      const root = join(fixture.dir, 'sites', other)
      mkdirSync(root, { recursive: true })
      writeFileSync(join(root, 'sentinel'), 'leave-me')
      writeFileSync(join(root, 'site.db'), 'not-the-legacy-file')
      fixture.install.prepare("INSERT INTO sites (id, slug, name, status, storage_ref, created_at) VALUES (?, 'neighbour', 'Neighbour', 'active', 'v2', '2026-12-01T00:00:00Z')").run(other)
    })
    await moveLegacySite(ctx(f, env))
    expect(storageRef(f, f.ctx.siteId)).toBe('v2')
    expect(storageRef(f, 'site_NEIGHBOUR01')).toBe('v2')
    expect(readFileSync(join(f.dir, 'sites', 'site_NEIGHBOUR01', 'sentinel'), 'utf8')).toBe('leave-me')
    expect(readFileSync(join(f.dir, 'sites', 'site_NEIGHBOUR01', 'site.db'), 'utf8')).toBe('not-the-legacy-file')
  })

  it('a v2 install with no legacy row is a no-op', async () => {
    const { f, env } = prepare()
    await moveLegacySite(ctx(f, env))
    const ino = statSync(join(f.dir, 'sites', f.ctx.siteId, 'site.db')).ino
    expect(existsSync(f.path)).toBe(true)
    const again = await moveLegacySite(ctx(f, env))
    expect(again.copied).toBe(false)
    expect(statSync(join(f.dir, 'sites', f.ctx.siteId, 'site.db')).ino).toBe(ino)
    expect(existsSync(f.path)).toBe(false)
    expect(existsSync(join(f.dir, 'install.db'))).toBe(true)
    expect(existsSync(join(f.dir, 'sites', f.ctx.siteId, 'site.db'))).toBe(true)
  })

  it('leaves the old database when it no longer matches the copy, and removes it only after a second good start', async () => {
    const { f, env } = prepare()
    await moveLegacySite(ctx(f, env))
    const bytes = readFileSync(f.path)
    bytes[0] = bytes[0]! ^ 0xff
    writeFileSync(f.path, bytes)
    await moveLegacySite(ctx(f, env))
    expect(existsSync(f.path)).toBe(true)
  })

  it('empties the old media and releases directories but keeps them, since they can be mount points', async () => {
    const { f, env } = prepare()
    await moveLegacySite(ctx(f, env))
    await moveLegacySite(ctx(f, env))
    expect(readdirSync(join(f.dir, 'media'))).toEqual([])
    expect(readdirSync(join(f.dir, 'releases'))).toEqual([])
    expect(readFileSync(join(f.dir, 'sites', f.ctx.siteId, 'media', 'originals', 'photo.jpg'), 'utf8')).toBe('original-bytes')
  })

  it.skipIf(process.getuid?.() === 0)('still starts when the old files cannot be removed', async () => {
    const { f, env } = prepare()
    await moveLegacySite(ctx(f, env))
    const locked = join(f.dir, 'media', 'originals')
    chmodSync(locked, 0o555)
    try {
      const again = await moveLegacySite(ctx(f, env))
      expect(again.openPath).toBe(join(f.dir, 'sites', f.ctx.siteId, 'site.db'))
      expect(existsSync(join(locked, 'photo.jpg'))).toBe(true)
    } finally {
      chmodSync(locked, 0o755)
    }
  })

  it('restores a pre-move backup onto the old paths, then the next move is v2 again', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    const backupRoot = keep(mkdtempSync(join(tmpdir(), 'sb-premove-bak-')))
    const legacy = legacySitePaths(f.path)
    await runBackup({
      install: f.install,
      sources: legacySource(f, legacy),
      dir: backupRoot,
      appVersion: 'test',
      secretKey: null,
      backupKey: null,
      forbidden: [f.dir],
      minFreeMargin: 0,
    })
    await moveLegacySite(ctx(f, env))
    const v2 = join(f.dir, 'sites', id, 'site.db')
    expect(statSync(v2).isFile()).toBe(true)
    f.install.close()
    const folder = readdirSync(backupRoot).find((name) => name.startsWith('backup-'))!
    const notes: string[] = []
    await restoreBackup({
      dir: join(backupRoot, folder),
      targets: { installDb: join(f.dir, 'install.db'), legacy: { db: f.path, media: legacy.media, root: legacy.root }, dataRoot: f.dir },
      siteMigrations: loadMigrationsFromDir(),
      secretKey: null,
      render: false,
      force: true,
      log: (line) => notes.push(line),
    })
    expect(notes.join('\n')).toMatch(/left that tree in place/)
    expect(isSqliteFile(f.path)).toBe(true)
    const install = (await import('../../server/services/multisite/phase1')).openInstallDb(join(f.dir, 'install.db'))
    f.install = install
    expect(storageRef(f, id)).toBe('legacy')
    const again = await moveLegacySite({ ...ctx(f, env), now: () => new Date('2026-12-18T11:00:00Z') })
    expect(again.copied).toBe(false)
    expect(storageRef(f, id)).toBe('v2')
    expect(statSync(v2).isFile()).toBe(true)
  })

  it('stops when the v2 tree and the restored legacy file differ, and does not delete the v2 tree', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    const backupRoot = keep(mkdtempSync(join(tmpdir(), 'sb-premove-bak-')))
    const legacy = legacySitePaths(f.path)
    await runBackup({
      install: f.install,
      sources: legacySource(f, legacy),
      dir: backupRoot,
      appVersion: 'test',
      secretKey: null,
      backupKey: null,
      forbidden: [f.dir],
      minFreeMargin: 0,
    })
    await moveLegacySite(ctx(f, env))
    const v2 = join(f.dir, 'sites', id, 'site.db')
    const Database = (await import('better-sqlite3')).default
    const edited = new Database(v2)
    edited.prepare("UPDATE pages SET title = 'Changed after the move' WHERE title = 'Give food'").run()
    edited.close()
    f.install.close()
    const folder = readdirSync(backupRoot).find((name) => name.startsWith('backup-'))!
    await restoreBackup({
      dir: join(backupRoot, folder),
      targets: { installDb: join(f.dir, 'install.db'), legacy: { db: f.path, media: legacy.media, root: legacy.root }, dataRoot: f.dir },
      siteMigrations: loadMigrationsFromDir(),
      secretKey: null,
      render: false,
      force: true,
    })
    const install = (await import('../../server/services/multisite/phase1')).openInstallDb(join(f.dir, 'install.db'))
    f.install = install
    expect(() => moveLegacySite({ ...ctx(f, env), now: () => new Date('2026-12-18T11:00:00Z') })).toThrow(/does not match/)
    expect(storageRef(f, id)).toBe('legacy')
    const still = new Database(v2, { readonly: true })
    try {
      expect(still.prepare('SELECT title FROM pages').pluck().get()).toBe('Changed after the move')
    } finally {
      still.close()
    }
  })

  it('holds publish jobs until the public-site include is in place', async () => {
    const { f } = prepare()
    resetPublicSiteReadyForTests()
    expect(jobLanes()).toEqual(['media', 'light'])
    const handle = (await import('../../server/db/client')).openDb(f.path, loadMigrationsFromDir())
    try {
      const ctx = { ...f.ctx, db: handle.db }
      const job = enqueueJob(ctx, 'publish', { pageId: f.pageId })
      expect(await runJobsOnce(ctx, { publish: { run: () => ({ ok: true }) } }, jobLanes())).toBe(0)
      expect(handle.sqlite.prepare('SELECT state FROM jobs WHERE id = ?').pluck().get(job)).toBe('queued')
      markPublicSiteReady()
      expect(jobLanes()).toBeUndefined()
      expect(await runJobsOnce(ctx, { publish: { run: () => ({ ok: true }) } })).toBe(1)
      expect(handle.sqlite.prepare('SELECT state FROM jobs WHERE id = ?').pluck().get(job)).toBe('done')
    } finally {
      handle.sqlite.close()
    }
  })

  it('a classic data directory still moves, and the same password signs in on the new file', async () => {
    const { f, env } = prepare()
    const id = f.ctx.siteId
    await moveLegacySite(ctx(f, env))
    const { openDb } = await import('../../server/db/client')
    const { linkInstall } = await import('../../server/services/install-db')
    const { findPerson } = await import('../../server/services/sign-in')
    const { PASSWORD } = await import('./fixture')
    const handle = openDb(join(f.dir, 'sites', id, 'site.db'), loadMigrationsFromDir())
    try {
      linkInstall(handle.db, f.install)
      const person = findPerson({ db: handle.db, siteId: id, registry: f.ctx.registry, now: () => new Date() }, f.people.admin.email, PASSWORD)
      expect(person?.id).toBe(f.people.admin.id)
    } finally {
      handle.sqlite.close()
    }
  })

  it('the shipped nginx include is the pre-move block, and compose mounts sites read-only', () => {
    const legacy = renderPublicSiteConf({ current: '/var/lib/sitebuilder/site/current', media: '/var/lib/sitebuilder/media' })
    expect(readFileSync('deploy/public-site.default.conf', 'utf8')).toBe(legacy)
    expect(legacy).toContain('root /var/lib/sitebuilder/site/current;')
    const moved = renderPublicSiteConf({ current: '/var/lib/sitebuilder/sites/site_ABC123/current', media: '/var/lib/sitebuilder/sites/site_ABC123/media' })
    expect(moved).toContain('root /var/lib/sitebuilder/sites/site_ABC123/current;')
    expect(moved).toContain('alias /var/lib/sitebuilder/sites/site_ABC123/media/renditions/;')
    const template = readFileSync('deploy/nginx.conf.template', 'utf8')
    expect(template).toContain('include /etc/nginx/public-site.conf;')
    expect(template).not.toContain('root /var/lib/sitebuilder/site/current;')
    expect(readFileSync('deploy/nginx.conf', 'utf8')).toBe(template)
    const entry = readFileSync('deploy/nginx-entrypoint.sh', 'utf8')
    expect(entry).toContain('"$EDGE"/*.conf')
    expect(entry).toContain('public-site.conf')
    expect(entry).toMatch(/if ! nginx -t; then[\s\S]*not reloading/)
    expect(readFileSync('deploy/docker-compose.yml', 'utf8')).toContain('${SITEBUILDER_DATA_DIR}/sites:/var/lib/sitebuilder/sites:ro')
  })
})
