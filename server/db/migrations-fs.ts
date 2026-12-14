// Load migration files from disk (tests, seed script, CLI). The Nitro server reads them as server assets.
// The files sit next to this module in the checkout and in the image's copied `server/` tree. A bundled
// copy of this module does not, so fall back to the app root.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appRoot } from '../../shared/app-root'
import type { MigrationFile } from './migrate'

function migrationsDir(): string {
  const beside = fileURLToPath(new URL('./migrations', import.meta.url))
  if (existsSync(beside)) return beside
  // The Nitro bundle's import.meta.url is file:///_entry.js, so `beside` is /migrations.
  // The running server loads migrations from server assets. This fallback is the copied tree.
  try {
    const rooted = join(appRoot(), 'server/db/migrations')
    if (existsSync(rooted)) return rooted
  } catch {
    // No app root. Callers that need the files report that themselves.
  }
  return beside
}

export const MIGRATIONS_DIR = migrationsDir()

export function loadMigrationsFromDir(dir: string = MIGRATIONS_DIR): MigrationFile[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }))
}
