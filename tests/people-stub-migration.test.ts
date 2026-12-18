// Migration 0019 drops site-file passwords, two-factor, last sign-in, sessions and auth tokens. Before it runs on a
// file that still holds them, they are copied into install.db and both files are backed up. A second open changes
// nothing. Sign-in afterwards reads install.db. The users stub still satisfies a foreign key.
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { openDb } from '../server/db/client'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { PEOPLE_STUB_MIGRATION } from '../server/db/migrate'
import { hashPassword, sha256 } from '../server/services/auth'
import { openSiteWithInstall } from '../server/services/install-db'
import { findPerson } from '../server/services/sign-in'
import { createDefaultRegistry } from '../shared/blocks/registry'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const all = loadMigrationsFromDir()
const before = all.filter((m) => !m.name.endsWith(PEOPLE_STUB_MIGRATION))
const PASSWORD = 'a-long-test-password'
const TOKEN = 'site-file-session-token-value'
const AT = '2026-12-01T00:00:00.000Z'
const NOW = () => new Date('2026-12-18T00:00:00Z')

/** A site file from just before 0019: one legacy-layout site, a password, a session and an unused invite. */
function oldInstall() {
  const dir = mkdtempSync(join(tmpdir(), 'skew-0019-'))
  dirs.push(dir)
  const path = join(dir, 'sitebuilder.db')
  const old = openDb(path, before)
  old.sqlite.prepare("INSERT INTO sites (id, name, primary_domain, settings, created_at) VALUES ('site_one', 'Old charity', 'old.example.org', '{}', ?)").run(AT)
  old.sqlite
    .prepare("INSERT INTO users (id, site_id, email, name, status, password_hash, totp, created_at, last_login_at) VALUES ('user_admin', 'site_one', 'admin@example.org', 'Admin', 'active', ?, 'totp-blob', ?, ?)")
    .run(hashPassword(PASSWORD), AT, AT)
  old.sqlite
    .prepare('INSERT INTO sessions (id, site_id, user_id, created_at, last_seen_at, expires_at) VALUES (?, \'site_one\', \'user_admin\', ?, ?, ?)')
    .run(sha256(TOKEN), AT, AT, '2026-12-30T00:00:00.000Z')
  old.sqlite
    .prepare("INSERT INTO auth_tokens (id, site_id, user_id, purpose, created_at, expires_at) VALUES ('tok_1', 'site_one', 'user_admin', 'invite', ?, ?)")
    .run(AT, '2026-12-30T00:00:00.000Z')
  old.sqlite.close()
  return { dir, path }
}

describe('migration 0019: the site file keeps a users stub', () => {
  it('backs both files up, copies sign-in into install.db, then drops the columns and tables', () => {
    const { dir, path } = oldInstall()
    const h = openSiteWithInstall(path, all)
    const cols = (h.sqlite.prepare("SELECT name FROM pragma_table_info('users') ORDER BY cid").all() as { name: string }[]).map((c) => c.name)
    expect(cols).toEqual(['id', 'site_id', 'email', 'name', 'status', 'created_at'])
    expect(h.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('sessions', 'auth_tokens')").all()).toEqual([])
    expect(h.install.prepare("SELECT value FROM install_settings WHERE key = 'sessions_authority'").pluck().get()).toBe('install')
    expect(h.install.prepare("SELECT storage_ref FROM sites WHERE id = 'site_one'").pluck().get()).toBe('legacy')
    const hash = h.install.prepare("SELECT password_hash FROM identities WHERE id = 'user_admin'").pluck().get() as string
    expect(hash.startsWith('scrypt$')).toBe(true)
    expect(h.install.prepare('SELECT id FROM sessions WHERE id = ?').get(sha256(TOKEN))).toBeTruthy()
    expect(h.install.prepare("SELECT purpose FROM auth_tokens WHERE id = 'tok_1'").pluck().get()).toBe('invite')

    const backups = readdirSync(dir).filter((f) => f.includes('.pre-0019-'))
    expect(backups.filter((f) => f.startsWith('sitebuilder.db')).length).toBe(1)
    expect(backups.filter((f) => f.startsWith('install.db')).length).toBe(1)
    const bak = new Database(join(dir, backups.find((f) => f.startsWith('sitebuilder.db'))!), { readonly: true })
    expect(bak.prepare("SELECT password_hash FROM users WHERE id = 'user_admin'").get()).toBeTruthy()
    expect(bak.prepare('SELECT id FROM sessions').get()).toBeTruthy()
    bak.close()

    const ctx = { db: h.db, siteId: 'site_one', registry: createDefaultRegistry(), now: NOW }
    expect(findPerson(ctx, 'admin@example.org', PASSWORD)?.id).toBe('user_admin')
    h.sqlite.prepare("INSERT INTO pages (id, site_id, slug, path, template, title, created_by, created_at, updated_at) VALUES ('pg_1', 'site_one', 'give', '/give', 'standard', 'Give', 'user_admin', ?, ?)").run(AT, AT)
    expect(h.sqlite.prepare("SELECT created_by FROM pages WHERE id = 'pg_1'").pluck().get()).toBe('user_admin')
    h.sqlite.prepare("INSERT INTO ai_sessions (id, site_id, user_id, task_type, target_type, target_id, state, created_at) VALUES ('ais_1', 'site_one', 'user_admin', 'alt_text', 'media', 'med_1', 'active', ?)").run(AT)
    expect(h.sqlite.prepare("SELECT user_id FROM ai_sessions WHERE id = 'ais_1'").pluck().get()).toBe('user_admin')
    expect(() => h.sqlite.prepare("INSERT INTO ai_sessions (id, site_id, user_id, task_type, target_type, target_id, state, created_at) VALUES ('ais_2', 'site_one', 'user_missing', 'alt_text', 'media', 'med_1', 'active', ?)").run(AT)).toThrow()

    h.install.close()
    h.sqlite.close()
  })

  it('a second open changes nothing and makes no new backup', () => {
    const { dir, path } = oldInstall()
    const first = openSiteWithInstall(path, all)
    first.install.close()
    first.sqlite.close()
    const count = () => readdirSync(dir).filter((f) => f.includes('.pre-0019-')).length
    const n = count()
    const second = openSiteWithInstall(path, all)
    expect(second.sqlite.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'password_hash'").get()).toBeUndefined()
    expect(second.install.prepare('SELECT id FROM sessions WHERE id = ?').get(sha256(TOKEN))).toBeTruthy()
    const ctx = { db: second.db, siteId: 'site_one', registry: createDefaultRegistry(), now: NOW }
    expect(findPerson(ctx, 'admin@example.org', PASSWORD)?.name).toBe('Admin')
    second.install.close()
    second.sqlite.close()
    expect(count()).toBe(n)
  })

  it('refuses to drop sign-in data when a file with people is opened without an install.db', () => {
    const { path } = oldInstall()
    expect(() => openDb(path, all)).toThrow(/openSiteWithInstall/)
    const cols = new Database(path, { readonly: true })
    expect(cols.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'password_hash'").get()).toBeTruthy()
    expect(cols.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()).toBeTruthy()
    cols.close()
    expect(existsSync(path)).toBe(true)
  })

  it('migrates an empty file straight through, with no backup', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skew-0019-'))
    dirs.push(dir)
    const path = join(dir, 'sitebuilder.db')
    const h = openDb(path, all)
    expect(h.sqlite.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'password_hash'").get()).toBeUndefined()
    expect(h.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()).toBeUndefined()
    h.sqlite.close()
    expect(readdirSync(dir).filter((f) => f.includes('.pre-0019-'))).toEqual([])
  })
})
