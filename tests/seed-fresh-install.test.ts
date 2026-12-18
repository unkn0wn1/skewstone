// A fresh install starts with a draft home page under sites/<id>/, no sitebuilder.db, and no sample donation form.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDb } from '../server/db/client'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { embeds, pages } from '../server/db/schema'
import { linkInstall } from '../server/services/install-db'
import { openInstallDb } from '../server/services/multisite/phase1'
import { findPerson } from '../server/services/sign-in'
import { createDefaultRegistry } from '../shared/blocks/registry'

function seed(dir: string, extra: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/seed.ts'], {
    env: { ...process.env, SITEBUILDER_DB_PATH: join(dir, 'sitebuilder.db'), SITEBUILDER_SITES_DATA_ROOT: dir, SEED_ADMIN_PASSWORD: 'test-only-password-1', SEED_SAMPLE_PAGES: '', ...extra },
    encoding: 'utf8',
  })
  expect(r.status, r.stderr).toBe(0)
  return r.stdout
}

function siteFile(dir: string): { install: ReturnType<typeof openInstallDb>; dbPath: string; siteId: string } {
  const install = openInstallDb(join(dir, 'install.db'))
  const siteId = String(install.prepare("SELECT id FROM sites WHERE status = 'active'").pluck().get())
  return { install, siteId, dbPath: join(dir, 'sites', siteId, 'site.db') }
}

describe('seed on a fresh install', () => {
  it('makes a draft Home page at / and nothing else, and is safe to run twice', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-seed-'))
    seed(dir)
    const again = seed(dir)
    expect(again).not.toContain('generated password')
    expect(existsSync(join(dir, 'sitebuilder.db'))).toBe(false)
    const { install, dbPath, siteId } = siteFile(dir)
    expect(existsSync(dbPath)).toBe(true)
    expect(install.prepare('SELECT storage_ref FROM sites WHERE id = ?').pluck().get(siteId)).toBe('v2')
    expect(readdirSync(join(dir, 'sites'))).toEqual([siteId])
    const { db, sqlite } = openDb(dbPath, loadMigrationsFromDir())
    const rows = db.select().from(pages).all()
    expect(rows.map((p) => [p.slug, p.template, p.publishedVersionId])).toEqual([['', 'home', null]])
    expect(db.select().from(embeds).all()).toHaveLength(0)
    sqlite.close()
    install.close()
  }, 30_000)

  it('signs in from install.db, and the site file has no password or sessions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-seed-'))
    seed(dir)
    const { install, dbPath, siteId } = siteFile(dir)
    const opened = openDb(dbPath, loadMigrationsFromDir())
    linkInstall(opened.db, install)
    const ctx = { db: opened.db, siteId, registry: createDefaultRegistry(), now: () => new Date() }
    expect(findPerson(ctx, 'admin@example.org', 'test-only-password-1')?.email).toBe('admin@example.org')
    expect(opened.sqlite.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'password_hash'").get()).toBeUndefined()
    expect(opened.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()).toBeUndefined()
    install.close()
    opened.sqlite.close()
  }, 30_000)

  it('adds the sample form and page only when samples are asked for', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-seed-'))
    seed(dir, { SEED_SAMPLE_PAGES: '1' })
    const { install, dbPath } = siteFile(dir)
    const { db, sqlite } = openDb(dbPath, loadMigrationsFromDir())
    expect(db.select().from(embeds).all().map((e) => e.name)).toEqual(['Example donation form'])
    expect(db.select().from(pages).all().map((p) => p.slug).sort()).toEqual(['', 'winter-appeal'])
    sqlite.close()
    install.close()
  }, 30_000)
})
