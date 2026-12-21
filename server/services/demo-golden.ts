// Build the immutable public-demo snapshot: a whole multisite install. Riverside and Lumenvale both live under
// sites/<id>/, install.db holds the demo person and the site list, and each site's confirmed address comes from the
// environment (demo-hosts.ts). Each visitor's sandbox is a copy of all of it, and the demo person is the install's
// operator there, so both sites appear in the switcher. Content: the riverside and lumenvale site kits, applied directly.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newId } from '../../shared/ids'
import { DEMO_EMAIL, DEMO_PASSWORD } from '../../shared/demo'
import { SITE_KITS } from '../../shared/kits'
import { loadMigrationsFromDir } from '../db/migrations-fs'
import { hashPassword } from './auth'
import type { ActingAs } from './context'
import { CORPORATE_NAME, CORPORATE_SLUG } from './demo-corporate'
import { assertDemoHostsConfigured, demoAdminOrigin, demoCorporateHost, demoRiversideHost, demoRootDomain } from './demo-hosts'
import { assertCurrentLink, chmodGoldenReadOnly, writeGoldenChecksum } from './demo-sandbox'
import { RIVERSIDE_NAME } from './demo-riverside'
import { applyKit } from './kits/apply'
import { addCustomDomain, confirmDomain } from './multisite/domains'
import { openInstallDb, siteSlug } from './multisite/phase1'
import { v2SitePaths } from './multisite/site-paths'
import { provisionSite } from './multisite/sites'
import { setMultisite, useMultisite } from './multisite/state'
import { SitePool } from './site-pool'

export interface DemoGoldenHost {
  host: string
  /** Directory (relative to a sandbox or the golden) whose `current` link holds the published site. */
  siteDir: string
  /** Directory (relative to a sandbox or the golden) holding the site's media. */
  mediaDir: string
}

/** The nginx `map` bodies for the demo edge: which sandbox directory serves each public host. */
export function demoHostMaps(hosts: DemoGoldenHost[]): { site: string; media: string } {
  const line = (host: string, value: string) => `${host} ${value};\n`
  return {
    site: hosts.map((h) => line(h.host, h.siteDir)).join(''),
    media: hosts.map((h) => line(h.host, h.mediaDir)).join(''),
  }
}

function dropWal(path: string) {
  rmSync(`${path}-wal`, { force: true })
  rmSync(`${path}-shm`, { force: true })
}

export async function buildDemoGolden(demoRoot: string, opts: { readOnly?: boolean; now?: () => Date } = {}): Promise<string> {
  if (process.env.SITEBUILDER_DEMO_MODE === '1') throw new Error('Build the golden snapshot with SITEBUILDER_DEMO_MODE unset.')
  assertDemoHostsConfigured()
  if (useMultisite()) throw new Error('Build the golden snapshot in its own process, not inside a running install.')
  const rootDomain = demoRootDomain()
  const riversideHost = demoRiversideHost()
  const corporateHost = demoCorporateHost()
  const adminOrigin = demoAdminOrigin()
  const now = opts.now ?? (() => new Date())
  const golden = join(demoRoot, 'golden')
  rmSync(golden, { recursive: true, force: true })
  mkdirSync(golden, { recursive: true })

  const installPath = join(golden, 'install.db')
  const install = openInstallDb(installPath)
  const pool = new SitePool({ cap: 4, dataRoot: golden, migrations: loadMigrationsFromDir, install, opened: () => null })
  setMultisite({ install, pool, dataRoot: golden, rootDomain })
  const userId = newId('user', now().getTime())
  install
    .prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, 'Demo team', ?, 'active', 1, ?, NULL)")
    .run(userId, DEMO_EMAIL, hashPassword(DEMO_PASSWORD), now().toISOString())
  const riversideSlug = siteSlug(RIVERSIDE_NAME)
  let riversideId = ''
  let corporateId = ''
  try {
    const actor: ActingAs = { id: userId, role: 'admin', isOperator: true }
    const first = provisionSite(install, pool, golden, { name: RIVERSIDE_NAME, slug: riversideSlug, adminIdentityId: userId, rootDomain, starterTemplates: false, starterSiteParts: false }, { now })
    riversideId = first.siteId
    const riversideDomain = addCustomDomain(install, riversideId, riversideHost, { now })
    confirmDomain(install, riversideId, riversideDomain.id, { now })
    const riversidePaths = v2SitePaths(golden, riversideId)
    const riversideRt = pool.get({ id: riversideId, slug: riversideSlug, storageRef: 'v2', status: 'active' })
    riversideRt.handle.sqlite.prepare('UPDATE sites SET settings = ? WHERE id = ?').run(JSON.stringify({ seo: { allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' } }), riversideId)
    await applyKit(SITE_KITS.riverside, riversideRt.ctx(now), actor, { mediaDir: riversidePaths.media, siteRoot: riversidePaths.root, adminUrl: `${adminOrigin}/pages`, buildDate: now() })

    const created = provisionSite(install, pool, golden, { name: CORPORATE_NAME, slug: CORPORATE_SLUG, adminIdentityId: userId, rootDomain, starterTemplates: false, starterSiteParts: false }, { now })
    corporateId = created.siteId
    const domain = addCustomDomain(install, corporateId, corporateHost, { now })
    confirmDomain(install, corporateId, domain.id, { now })
    const paths = v2SitePaths(golden, corporateId)
    const rt = pool.get({ id: corporateId, slug: created.slug, storageRef: 'v2', status: 'active' })
    await applyKit(SITE_KITS.lumenvale, rt.ctx(now), actor, { mediaDir: paths.media, siteRoot: paths.root, adminUrl: `${adminOrigin}/s/${CORPORATE_SLUG}/pages`, buildDate: now() })
  } finally {
    setMultisite(null)
  }

  for (const id of [riversideId, corporateId]) {
    pool.get({ id, slug: '', storageRef: 'v2', status: 'active' }).handle.sqlite.pragma('wal_checkpoint(TRUNCATE)')
  }
  install.pragma('wal_checkpoint(TRUNCATE)')
  pool.closeAll()
  install.close()
  for (const id of [riversideId, corporateId]) dropWal(join(v2SitePaths(golden, id).root, 'site.db'))
  dropWal(installPath)
  assertCurrentLink(golden)

  const riversideDir = `sites/${riversideId}`
  const corporateDir = `sites/${corporateId}`
  const maps = demoHostMaps([
    { host: riversideHost, siteDir: riversideDir, mediaDir: `${riversideDir}/media` },
    { host: `${riversideSlug}.${rootDomain}`, siteDir: riversideDir, mediaDir: `${riversideDir}/media` },
    { host: corporateHost, siteDir: corporateDir, mediaDir: `${corporateDir}/media` },
    { host: `${CORPORATE_SLUG}.${rootDomain}`, siteDir: corporateDir, mediaDir: `${corporateDir}/media` },
  ])
  writeFileSync(join(golden, 'nginx-site.map'), maps.site)
  writeFileSync(join(golden, 'nginx-media.map'), maps.media)
  writeGoldenChecksum(golden)
  if (opts.readOnly) chmodGoldenReadOnly(golden)
  return golden
}
