// Open the Riverside site in a showcase copy of the demo golden. The golden is a
// multisite install: install.db and sites/<id>/site.db. Never the public golden.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { SITE_KITS } from '../../shared/kits'
import { openV2Runtime, readInstallSites } from '../republish'

export function openShowcaseGolden(dataDir: string) {
  const golden = join(dataDir, 'golden')
  const installPath = join(golden, 'install.db')
  if (!existsSync(installPath)) throw new Error(`No install.db at ${installPath}. Seed the showcase copy first.`)
  const install = new Database(installPath)
  install.pragma('journal_mode = WAL')
  install.pragma('foreign_keys = ON')
  install.pragma('busy_timeout = 5000')
  const name = SITE_KITS.riverside.label
  const named = install.prepare(`SELECT id FROM sites WHERE name = ? AND status = 'active'`).get(name) as { id: string } | undefined
  const site = named ? readInstallSites(install).find((row) => row.id === named.id) : undefined
  if (!site) {
    install.close()
    throw new Error(`The showcase copy has no active ${name} site.`)
  }
  try {
    const handle = openV2Runtime(install, golden, site)
    return { golden, install, pool: handle.pool, runtime: handle.runtime, site }
  } catch (error) {
    install.close()
    throw error
  }
}
