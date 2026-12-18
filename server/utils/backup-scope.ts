// What one install-wide backup covers in this process: install.db and every site under the data root.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { appRoot } from '../../shared/app-root'
import type Database from 'better-sqlite3'
import { maybeInstallOf } from '../services/install-db'
import { useMultisite } from '../services/multisite/state'
import { tryDefaultRuntime } from './state'

export function backupScope(): { install: Database.Database; dataRoot: string } | null {
  const ms = useMultisite()
  if (ms) return { install: ms.install, dataRoot: ms.dataRoot }
  const rt = tryDefaultRuntime()
  if (!rt) return null
  const install = maybeInstallOf(rt.ctx())
  if (!install) return null
  const dataRoot = process.env.SITEBUILDER_SITES_DATA_ROOT ?? dirname(install.name)
  return { install, dataRoot }
}

let version: string | null = null
/** The app version for the manifest: package.json at the app root, else "unknown". */
export function appVersion(): string {
  if (version) return version
  try {
    version = String(JSON.parse(readFileSync(join(appRoot(), 'package.json'), 'utf8')).version ?? 'unknown')
  } catch {
    version = process.env.npm_package_version ?? 'unknown'
  }
  return version
}
