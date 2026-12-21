// Open the database and run migrations on start-up. Migrations ship as Nitro server assets.
import { existsSync, mkdirSync } from 'node:fs'
import { defineNitroPlugin, useStorage } from 'nitropack/runtime'
import { dirname, join } from 'node:path'
import type { MigrationFile } from '../db/migrate'
import { demoMode } from '../services/demo-mode'
import { setDemoMigrations } from '../services/demo-sandbox'
import { adoptSessionAuthority, openInstallDb } from '../services/multisite/phase1'
import { defaultInstallPath, linkInstall, openProcessDatabase } from '../services/install-db'
import { revokeInstallSessionsFor } from '../services/multisite/install-sessions'
import { databaseToOpen, isSqliteFile } from '../services/multisite/move-open'
import { ensureV2PublicInclude, moveLegacySite } from '../services/multisite/move-site'
import { multisiteEnabled, setSessionsRevokedListener } from '../services/multisite/principal'
import { setMultisite } from '../services/multisite/state'
import { SitePool } from '../services/site-pool'
import { processRuntime, setDbHandle, setOnlySiteLookup, setSiteRuntimeLookup } from '../utils/state'

/** Local and non-Compose starts still need these directories. Compose uses the prepare service: nginx can create the bind mounts as root before Node runs. */
function ensureV2Dirs(legacyPath: string, dataRoot: string): void {
  if (legacyPath === ':memory:') return
  mkdirSync(dirname(legacyPath), { recursive: true })
  mkdirSync(join(dataRoot, 'sites'), { recursive: true })
  mkdirSync(join(dataRoot, 'edge'), { recursive: true })
}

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
  const dataRoot = process.env.SITEBUILDER_SITES_DATA_ROOT ?? dirname(legacyPath)
  ensureV2Dirs(legacyPath, dataRoot)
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
  // A fresh install has no sitebuilder.db. Opening a missing path would create an empty one.
  const choice = legacyPath === ':memory:' ? null : databaseToOpen(install, legacyPath)
  if (legacyPath === ':memory:' || (choice && existsSync(choice.path) && isSqliteFile(choice.path))) {
    const opened = openProcessDatabase(install, legacyPath, files)
    setDbHandle(opened.handle, opened.paths.db, opened.paths)
    console.info(JSON.stringify({ level: 'info', msg: 'database ready', path: opened.paths.db, migrations: files.length }))
    // A classic file that still has sessions is copied once. After migration 0019 the tables are gone.
    try {
      const adopted = adoptSessionAuthority(opened.handle.sqlite, install)
      if (adopted.copied) console.info(JSON.stringify({ level: 'info', msg: 'sessions now live in install.db', path: installPath, sessions: adopted.sessions, authTokens: adopted.authTokens }))
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', msg: 'session copy into install.db stopped before marking it the authority', error: err instanceof Error ? err.message : String(err) }))
    }
    linkInstall(opened.handle.db, install)
  }
  // The pool starts even before the first site exists, so seed can add one without a restart.
  // SITEBUILDER_MULTISITE is ignored. There is no boot-time copy of a site file into install.db.
  if (multisiteEnabled() && legacyPath !== ':memory:') {
    const pool = new SitePool({
      cap: Number(process.env.SITEBUILDER_SITE_POOL_CAP ?? 32),
      dataRoot,
      install,
      migrations: () => files,
      opened: processRuntime,
      hasPendingJobs: (rt) => !!rt.handle.sqlite.prepare("SELECT 1 FROM jobs WHERE state IN ('queued', 'running') LIMIT 1").get(),
      // Same plugin check as boot. The request middleware and the worker await it; get() itself stays synchronous.
      loadPlugins: true,
    })
    setMultisite({ install, pool, dataRoot, rootDomain: process.env.SITEBUILDER_SITES_ROOT_DOMAIN ?? null })
    setOnlySiteLookup(() => {
      // No process file: the oldest site stands in for it, so a short address and plugin boot still have a database.
      const row = install.prepare("SELECT id, slug, storage_ref AS storageRef, status FROM sites WHERE status = 'active' ORDER BY created_at, id LIMIT 1").get() as { id: string; slug: string; storageRef: 'legacy' | 'v2'; status: string } | undefined
      if (!row) return null
      try {
        return pool.get(row)
      } catch {
        return null
      }
    })
    setSiteRuntimeLookup((siteId) => pool.runtimeOf(siteId))
    setSessionsRevokedListener((userId) => revokeInstallSessionsFor(install, userId))
    ensureV2PublicInclude(install, dataRoot, process.env)
    console.info(JSON.stringify({ level: 'info', msg: 'site pool on: short addresses follow the session, sites under /s/<slug>', dataRoot }))
  }
})
