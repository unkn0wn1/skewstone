// Open the database and run migrations on start-up. Migrations ship as Nitro server assets.
import { mkdirSync } from 'node:fs'
import { defineNitroPlugin, useStorage } from 'nitropack/runtime'
import { dirname } from 'node:path'
import { openDb } from '../db/client'
import type { MigrationFile } from '../db/migrate'
import { demoMode } from '../services/demo-mode'
import { setDemoMigrations } from '../services/demo-sandbox'
import { adoptSessionAuthority, openInstallDb } from '../services/multisite/phase1'
import { defaultInstallPath, linkInstall, migrateWithInstall, syncLegacySite } from '../services/install-db'
import { revokeInstallSessionsFor } from '../services/multisite/install-sessions'
import { multisiteEnabled, setSessionsRevokedListener } from '../services/multisite/principal'
import { setMultisite } from '../services/multisite/state'
import { SitePool } from '../services/site-pool'
import { legacySiteId } from '../services/site-runtime'
import { setDbHandle, tryDefaultRuntime } from '../utils/state'

export default defineNitroPlugin(async () => {
  const storage = useStorage('assets:migrations')
  const keys = (await storage.getKeys()).filter((k) => k.endsWith('.sql'))
  const files: MigrationFile[] = []
  for (const key of keys) files.push({ name: key, sql: String(await storage.getItem(key)) })
  if (demoMode()) {
    setDemoMigrations(files)
    console.info(JSON.stringify({ level: 'info', msg: 'demo mode: migrations loaded', migrations: files.length }))
    return
  }
  const path = process.env.SITEBUILDER_DB_PATH ?? '.data/sitebuilder.db'
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  // Every install has an install.db (ADR 0021): people's access lives there. SITEBUILDER_INSTALL_DB, or next to the
  // site file. It is opened first: the migration that drops the roles columns copies them into it (with backups).
  const installPath = defaultInstallPath(path)
  const install = openInstallDb(installPath)
  const handle = openDb(path, files, migrateWithInstall(install))
  setDbHandle(handle, path)
  console.info(JSON.stringify({ level: 'info', msg: 'database ready', path, migrations: files.length }))
  // Copy site-file sessions into install.db once, without deleting sessions the site file does not have.
  // A person the site file has and install.db does not, with no role column left to copy, is logged and the key
  // is left unset. The sync below still runs.
  try {
    const adopted = adoptSessionAuthority(handle.sqlite, install)
    if (adopted.copied) console.info(JSON.stringify({ level: 'info', msg: 'sessions now live in install.db', path: installPath, sessions: adopted.sessions, authTokens: adopted.authTokens }))
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', msg: 'session copy into install.db stopped before marking it the authority', error: err instanceof Error ? err.message : String(err) }))
  }
  // Site #1's row is copied on every start (once it exists). An identity that already has a password or two-factor is not overwritten.
  try {
    if (syncLegacySite(handle.sqlite, install)) console.info(JSON.stringify({ level: 'info', msg: 'install.db synced', path: installPath }))
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', msg: 'install.db sync failed; the last copied state stays in force', error: err instanceof Error ? err.message : String(err) }))
  }
  // After the sync, so token owners are identities when the site file's tokens move into install.db (ADR 0031).
  linkInstall(handle.db, install)
  // Multisite stage 6: several sites, one sign-in. Off unless SITEBUILDER_MULTISITE=1.
  if (multisiteEnabled() && path !== ':memory:') {
    const siteId = legacySiteId(handle.db)
    if (siteId) {
      const dataRoot = process.env.SITEBUILDER_SITES_DATA_ROOT ?? dirname(installPath)
      const pool = new SitePool({
        cap: Number(process.env.SITEBUILDER_SITE_POOL_CAP ?? 32),
        dataRoot,
        install,
        migrations: () => files,
        legacy: tryDefaultRuntime,
        hasPendingJobs: (rt) => !!rt.handle.sqlite.prepare("SELECT 1 FROM jobs WHERE state IN ('queued', 'running') LIMIT 1").get(),
      })
      setMultisite({ install, pool, dataRoot, legacySiteId: siteId, rootDomain: process.env.SITEBUILDER_SITES_ROOT_DOMAIN ?? null })
      setSessionsRevokedListener((userId) => revokeInstallSessionsFor(install, userId))
      console.info(JSON.stringify({ level: 'info', msg: 'multisite on (stage 6): sessions in install.db, sites under /s/<slug>', dataRoot }))
    } else {
      console.error(JSON.stringify({ level: 'error', msg: 'SITEBUILDER_MULTISITE is set but there is no site yet; multisite stays off until setup' }))
    }
  }
})
