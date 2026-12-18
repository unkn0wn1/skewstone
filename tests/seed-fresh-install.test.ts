// Gap list G9: a fresh install starts with a draft home page, no stray "About us", and no sample donation form.
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDb } from '../server/db/client'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { embeds, pages, sites } from '../server/db/schema'
import { openSiteWithInstall } from '../server/services/install-db'
import { findPerson } from '../server/services/sign-in'
import { createDefaultRegistry } from '../shared/blocks/registry'

function seed(dbPath: string, extra: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/seed.ts'], { env: { ...process.env, SITEBUILDER_DB_PATH: dbPath, SEED_ADMIN_PASSWORD: 'test-only-password-1', SEED_SAMPLE_PAGES: '', ...extra }, encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
}

describe('seed on a fresh install', () => {
  it('makes a draft Home page at / and nothing else, and is safe to run twice', () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), 'sb-seed-')), 'sb.db')
    seed(dbPath)
    seed(dbPath)
    const { db, sqlite } = openDb(dbPath, loadMigrationsFromDir())
    const rows = db.select().from(pages).all()
    expect(rows.map((p) => [p.slug, p.template, p.publishedVersionId])).toEqual([['', 'home', null]])
    expect(db.select().from(embeds).all()).toHaveLength(0)
    sqlite.close()
  }, 30_000)

  it('signs in from install.db, and the site file has no password or sessions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-seed-'))
    const dbPath = join(dir, 'sb.db')
    seed(dbPath)
    const opened = openSiteWithInstall(dbPath, loadMigrationsFromDir())
    const siteId = opened.db.select({ id: sites.id }).from(sites).get()!.id
    const ctx = { db: opened.db, siteId, registry: createDefaultRegistry(), now: () => new Date() }
    expect(findPerson(ctx, 'admin@example.org', 'test-only-password-1')?.email).toBe('admin@example.org')
    expect(opened.sqlite.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'password_hash'").get()).toBeUndefined()
    expect(opened.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()).toBeUndefined()
    expect(opened.install.prepare("SELECT storage_ref FROM sites WHERE id = ?").pluck().get(siteId)).toBe('legacy')
    opened.install.close()
    opened.sqlite.close()
  }, 30_000)

  it('adds the sample form and page only when samples are asked for', () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), 'sb-seed-')), 'sb.db')
    seed(dbPath, { SEED_SAMPLE_PAGES: '1' })
    const { db, sqlite } = openDb(dbPath, loadMigrationsFromDir())
    expect(db.select().from(embeds).all().map((e) => e.name)).toEqual(['Example donation form'])
    expect(db.select().from(pages).all().map((p) => p.slug).sort()).toEqual(['', 'winter-appeal'])
    sqlite.close()
  }, 30_000)
})
