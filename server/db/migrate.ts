// A tiny migration runner for the SQL files drizzle-kit generates. Works from the file system
// (tests, seed) or from Nitro server assets (production build). See ADR 0009.
import type Database from 'better-sqlite3'

export interface MigrationFile {
  name: string
  sql: string
}

/** The migration that moves roles out of the site file. Its opener must copy them to install.db first. */
export const ACCESS_DROP_MIGRATION = '0013_access_in_install.sql'

/** The migration that drops site-file passwords, two-factor, last sign-in, sessions and auth tokens. */
export const PEOPLE_STUB_MIGRATION = '0019_people_stub.sql'

export interface MigrateOptions {
  /**
   * Called once, just before 0013 drops `users.role` and `users.is_operator`, with the site file's connection. It must
   * make install.db hold every role (and back up what it needs). Without it, 0013 refuses to run on a file that still
   * has people in it, so a role is never lost by opening a database the wrong way.
   */
  beforeAccessDrop?: (sqlite: Database.Database) => void
  /**
   * Called once, just before 0019 drops site-file sign-in columns and tables. It must back up the site file and
   * install.db. Without it, 0019 refuses to run on a file that still holds that data.
   */
  beforePeopleStubDrop?: (sqlite: Database.Database) => void
}

export function runMigrations(sqlite: Database.Database, files: MigrationFile[], opts: MigrateOptions = {}): string[] {
  sqlite.exec('CREATE TABLE IF NOT EXISTS __migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
  const done = new Set((sqlite.prepare('SELECT name FROM __migrations').all() as { name: string }[]).map((r) => r.name))
  const applied: string[] = []
  const sorted = [...files].filter((f) => f.name.endsWith('.sql')).sort((a, b) => a.name.localeCompare(b.name))
  for (const file of sorted) {
    if (done.has(file.name)) continue
    if (file.name.endsWith(ACCESS_DROP_MIGRATION)) beforeAccessDrop(sqlite, opts)
    if (file.name.endsWith(PEOPLE_STUB_MIGRATION)) beforePeopleStubDrop(sqlite, opts)
    const statements = file.sql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)
    sqlite.transaction(() => {
      for (const statement of statements) sqlite.exec(statement)
      sqlite.prepare('INSERT INTO __migrations (name, applied_at) VALUES (?, ?)').run(file.name, new Date().toISOString())
    })()
    applied.push(file.name)
  }
  return applied
}

function beforeAccessDrop(sqlite: Database.Database, opts: MigrateOptions): void {
  const hasRole = (sqlite.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'role'").get() as unknown) !== undefined
  if (!hasRole) return
  const people = (sqlite.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n
  if (people === 0) return
  if (!opts.beforeAccessDrop) {
    throw new Error('This database still holds people with roles. Open it with openSiteWithInstall so their roles are copied to install.db before the roles column is dropped.')
  }
  opts.beforeAccessDrop(sqlite)
}

/** True when this file still has a password column and at least one person or session to lose. */
function signInDataLeft(sqlite: Database.Database): boolean {
  const hasPassword = sqlite.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'password_hash'").get() !== undefined
  if (!hasPassword) return false
  const people = (sqlite.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n
  if (people > 0) return true
  const sessions = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()
  if (!sessions) return false
  return ((sqlite.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }).n) > 0
}

function beforePeopleStubDrop(sqlite: Database.Database, opts: MigrateOptions): void {
  if (!signInDataLeft(sqlite)) return
  if (!opts.beforePeopleStubDrop) {
    throw new Error('This database still holds sign-in data in the site file. Open it with openSiteWithInstall so it is backed up and copied to install.db before those columns are dropped.')
  }
  opts.beforePeopleStubDrop(sqlite)
}
