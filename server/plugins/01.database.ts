// Open the database and run migrations on start-up. Migrations ship as Nitro server assets.
import { mkdirSync } from 'node:fs'
import { defineNitroPlugin, useStorage } from 'nitropack/runtime'
import { dirname } from 'node:path'
import type { MigrationFile } from '../db/migrate'
import { demoMode } from '../services/demo-mode'
import { setDemoMigrations } from '../services/demo-sandbox'
import { adoptSessionAuthority, openInstallDb } from '../services/multisite/phase1'
import { defaultInstallPath, linkInstall, openProcessDatabase, syncLegacySite } from '../services/install-db'
import { revokeInstallSessionsFor } from '../services/multisite/install-sessions'
import { moveLegacySite } from '../services/multisite/move-site'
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
  const legacyPath = process.env.SITEBUILDER_DB_PATH ?? '.data/sitebuilder.db'
  if (legacyPath !== ':memory:') mkdirSync(dirname(legacyPath), { recursive: true })
  // Every install has an install.db (ADR 0021): people's access lives there. SITEBUILDER_INSTALL_DB, or next to the
  // site file. It is opened first: the migration that drops the roles columns copies them into it (with backups).
  // The legacy file is not opened until the move has finished. A marker at the old path is not a database.
  const installPath = defaultInstallPath(legacyPath)
  const install = openInstallDb(installPath)
  try {
    moveLegacySite({ install, legacyDb: legacyPath })
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', msg: 'v2 move failed; not serving', error: err instanceof Error ? err.message : String(err) }))
    process.exit(1)
  }
  const opened = openProcessDatabase(install, legacyPath, files)
  const path = opened.paths.db
  const handle = opened.handle
  setDbHandle(handle, path, opened.paths)
  console.info(JSON.stringify({ level: 'info', msg: 'database ready', path, migrations: files.length }))
  // If a site file still has sessions, copy them once. After migration 0019 the tables are gone and this
  // only marks install.db the authority when it is not already. A person the site file has and install.db does
  // not, with no role column left to copy, is logged and the key is left unset. The sync below still runs.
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
  // The pool starts once a site exists. SITEBUILDER_MULTISITE is ignored.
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
      console.info(JSON.stringify({ level: 'info', msg: 'site pool on: short addresses follow the session, sites under /s/<slug>', dataRoot }))
    }
  }
})
