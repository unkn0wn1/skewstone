#!/usr/bin/env tsx
// Multisite stage 7 (ADR 0025): site tools for an install with install.db.
//
//   npx tsx scripts/site.ts import --from <dir> --slug <slug> [--site <slug-or-id>] [--name <name>] [--source-key-file <file>]
//   npx tsx scripts/site.ts create --kit riverside --slug <slug> --admin-email <email> [--name <name>] [--no-content]
//
// `create` makes a new site from a kit. The first admin must already have an account here.
// `--no-content` applies only the look. The kit keys are the ones in SITE_KITS.
//
// <dir> is a COPY of an install's data: install.db and sites/<id>/ (site.db, media, releases). A pre-move copy still
// has data/sitebuilder.db (or sitebuilder.db), media/ and site/. Never point it at a live directory. When the copy
// holds more than one site, pass --site <slug-or-id>. This install's paths and key come from the usual env
// (SITEBUILDER_INSTALL_DB, SITEBUILDER_SECRET_KEY, SITEBUILDER_SITES_DATA_ROOT, SITEBUILDER_SITES_ROOT_DOMAIN).
// The source key, needed only if the source stores secrets, is read from --source-key-file or
// SITEBUILDER_SOURCE_SECRET_KEY and never printed. Prints a JSON summary (counts and ids, no secrets).
// Re-running for the same source or slug is refused.
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { secretKeyFromEnv } from '../server/services/auth'
import { importSite } from '../server/services/multisite/import'
import { openInstallDb } from '../server/services/multisite/phase1'
import { provisionFromKit } from '../server/services/multisite/site-templates'
import { setMultisite } from '../server/services/multisite/state'
import { SitePool } from '../server/services/site-pool'
import { findImportCopy } from './site-import-source'

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag)
}

const [cmd] = process.argv.slice(2)
const from = arg('--from')
const slug = arg('--slug')
const installPath = process.env.SITEBUILDER_INSTALL_DB
if (cmd === 'create') {
  const kit = arg('--kit')
  const email = arg('--admin-email')?.trim().toLowerCase()
  if (!kit || !slug || !email || !installPath) {
    console.log('Usage: SITEBUILDER_INSTALL_DB=… npx tsx scripts/site.ts create --kit riverside --slug <slug> --admin-email <email> [--name <name>] [--no-content]')
    process.exit(1)
  }
  const dataRoot = process.env.SITEBUILDER_SITES_DATA_ROOT ?? dirname(installPath)
  const install = openInstallDb(installPath)
  const pool = new SitePool({ cap: 4, dataRoot, migrations: loadMigrationsFromDir, opened: () => null })
  try {
    // Publishing reads the site's address from install.db, so the kit's first release has the right canonical links.
    setMultisite({ install, pool, dataRoot, rootDomain: process.env.SITEBUILDER_SITES_ROOT_DOMAIN ?? null })
    const who = install.prepare("SELECT id FROM identities WHERE lower(email) = ? AND status = 'active'").get(email) as { id: string } | undefined
    if (!who) throw new Error('No active account with that email on this install.')
    const r = await provisionFromKit(install, pool, dataRoot, { kit, slug, name: arg('--name'), content: hasFlag('--no-content') ? false : undefined, adminIdentityId: who.id, rootDomain: process.env.SITEBUILDER_SITES_ROOT_DOMAIN ?? null })
    console.log(JSON.stringify(r))
  } finally {
    pool.closeAll()
    install.close()
  }
  process.exit(0)
}
if (cmd !== 'import' || !from || !slug || !installPath) {
  console.log('Usage: SITEBUILDER_INSTALL_DB=… npx tsx scripts/site.ts import --from <copy dir> --slug <slug> [--site <slug-or-id>] [--name <name>] [--source-key-file <file>]')
  process.exit(cmd === 'import' ? 1 : 0)
}
const source = findImportCopy(from, arg('--site') ?? null)
const keyText = arg('--source-key-file') ? readFileSync(arg('--source-key-file')!, 'utf8').trim() : process.env.SITEBUILDER_SOURCE_SECRET_KEY
const sourceKey = keyText ? secretKeyFromEnv(keyText) : null
const targetKey = process.env.SITEBUILDER_SECRET_KEY ? secretKeyFromEnv(process.env.SITEBUILDER_SECRET_KEY) : null
const dataRoot = process.env.SITEBUILDER_SITES_DATA_ROOT ?? dirname(installPath)
const install = openInstallDb(installPath)
const pool = new SitePool({ cap: 4, dataRoot, migrations: loadMigrationsFromDir, opened: () => null })
try {
  const r = importSite(install, pool, dataRoot, {
    from: source,
    slug,
    name: arg('--name'),
    sourceKey,
    targetKey,
    rootDomain: process.env.SITEBUILDER_SITES_ROOT_DOMAIN ?? null,
  })
  console.log(JSON.stringify({ siteId: r.siteId, slug: r.slug, sourceSiteId: r.sourceSiteId, siteIdRewritten: r.siteIdRewritten, people: r.people, secrets: r.secrets, agentTokens: r.agentTokens, idsRewritten: Object.keys(r.idMap).length }))
} finally {
  pool.closeAll()
  install.close()
}
