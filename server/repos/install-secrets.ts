// install.db install_secrets. Queries only. The service encrypts and decrypts.
import type Database from 'better-sqlite3'

export function readInstallSecret(install: Database.Database, name: string): string | null {
  const row = install.prepare('SELECT ciphertext FROM install_secrets WHERE name = ?').get(name) as { ciphertext: string } | undefined
  return row?.ciphertext ?? null
}

export function hasInstallSecret(install: Database.Database, name: string): boolean {
  return !!install.prepare('SELECT 1 FROM install_secrets WHERE name = ?').get(name)
}

export function writeInstallSecret(install: Database.Database, name: string, ciphertext: string): void {
  install.prepare('INSERT INTO install_secrets (name, ciphertext) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET ciphertext = excluded.ciphertext').run(name, ciphertext)
}

export function deleteInstallSecret(install: Database.Database, name: string): void {
  install.prepare('DELETE FROM install_secrets WHERE name = ?').run(name)
}
