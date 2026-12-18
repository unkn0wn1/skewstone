#!/usr/bin/env tsx
// Re-render every live page of a site into a new release. Drafts stay drafts.
// Run with the builder stopped. A running server does the same job with rebuild_site.
//
//   npx tsx scripts/republish.ts <slug-or-id>
//   npx tsx scripts/republish.ts --all
//
// SITEBUILDER_DB_PATH finds the data directory (default .data/sitebuilder.db). It is the
// pre-move path, not the live database. Sites are opened from sites/<id>/ through the pool.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { openInstallDb } from '../server/services/multisite/phase1'
import { v2SitePaths } from '../server/services/multisite/site-paths'
import { syncEnabledPlugins } from '../server/services/plugins/load'
import { rebuildPublishedSite } from '../server/services/publish'
import { createFileReleaseWriter } from '../server/services/release'
import { SitePool, type PoolSite } from '../server/services/site-pool'
import { installPathsFromEnv, parseRepublishArgs, REPUBLISH_USAGE, selectRepublishSites } from './republish-sites'

type InstallDb = ReturnType<typeof openInstallDb>

export function readInstallSites(install: InstallDb): PoolSite[] {
  return install.prepare(`SELECT id, slug, storage_ref AS storageRef, status FROM sites ORDER BY CASE storage_ref WHEN 'legacy' THEN 0 ELSE 1 END, created_at, id`).all() as PoolSite[]
}

/** Open install.db. Does not create one, and does not open the pre-move site file. */
export function openInstallForScript(): { dataRoot: string; install: InstallDb; sites: PoolSite[] } {
  const paths = installPathsFromEnv()
  if (paths.installPath !== ':memory:' && !existsSync(paths.installPath)) {
    throw new Error(`No install.db at ${paths.installPath}. SITEBUILDER_DB_PATH names the data directory and the pre-move file, not the live site database.`)
  }
  const install = openInstallDb(paths.installPath)
  return { dataRoot: paths.dataRoot, install, sites: readInstallSites(install) }
}

/** Open the site's v2 file. Refuses to create one when the move has not written it yet. */
export function openV2Runtime(install: InstallDb, dataRoot: string, site: PoolSite) {
  const dbFile = v2SitePaths(dataRoot, site.id).db
  if (!existsSync(dbFile)) {
    throw new Error(`No database at ${dbFile} for ${site.slug}. A site that has not moved has no sites/<id>/site.db yet. Start the builder once so the move can finish, then stop it and run this again.`)
  }
  const files = loadMigrationsFromDir()
  const pool = new SitePool({ cap: 4, dataRoot, install, migrations: () => files, opened: () => null, hasPendingJobs: () => false })
  return { pool, runtime: pool.get(site) }
}

function isDirectRun(): boolean {
  const entry = process.argv[1]
  return !!entry && import.meta.url === pathToFileURL(resolve(entry)).href
}

async function republishChosen(sites: PoolSite[], dataRoot: string, install: InstallDb, choice: { all: boolean; site: string | null }): Promise<void> {
  const files = loadMigrationsFromDir()
  const pool = new SitePool({ cap: 32, dataRoot, install, migrations: () => files, opened: () => null, hasPendingJobs: () => false })
  try {
    const now = () => new Date()
    for (const site of selectRepublishSites(sites, choice)) {
      const dbFile = v2SitePaths(dataRoot, site.id).db
      if (!existsSync(dbFile)) {
        throw new Error(`No database at ${dbFile} for ${site.slug}. A site that has not moved has no sites/<id>/site.db yet. Start the builder once so the move can finish, then stop it and run this again.`)
      }
      const rt = pool.get(site)
      rt.registry = await syncEnabledPlugins(rt.handle.db, site.id, now())
      const rebuilt = await rebuildPublishedSite(rt.ctx(now), createFileReleaseWriter(rt.paths.root, { mediaDir: rt.paths.media }))
      console.log(`${site.slug}: re-rendered ${rebuilt.pages} live pages as ${rebuilt.releaseId}.`)
    }
  } finally {
    pool.closeAll()
  }
}

async function main(): Promise<number> {
  let parsed: ReturnType<typeof parseRepublishArgs>
  try {
    parsed = parseRepublishArgs(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error(REPUBLISH_USAGE)
    return 1
  }
  if (parsed.help) {
    console.log(REPUBLISH_USAGE)
    return 0
  }
  let opened: ReturnType<typeof openInstallForScript>
  try {
    opened = openInstallForScript()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
  try {
    await republishChosen(opened.sites, opened.dataRoot, opened.install, parsed)
    return 0
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  } finally {
    opened.install.close()
  }
}

if (isDirectRun()) process.exit(await main())
