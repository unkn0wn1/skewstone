// install.db install_settings. Queries only.
import type Database from 'better-sqlite3'

export function readInstallSetting(install: Database.Database, key: string): string | null {
  return (install.prepare('SELECT value FROM install_settings WHERE key = ?').pluck().get(key) as string | undefined) ?? null
}

export function writeInstallSetting(install: Database.Database, key: string, value: string | null, now: Date): void {
  if (value === null) {
    install.prepare('DELETE FROM install_settings WHERE key = ?').run(key)
    return
  }
  install.prepare('INSERT INTO install_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, value, now.toISOString())
}
