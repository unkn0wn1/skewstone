// Publish one site kit to a directory, for the quality checks. Not the public demo.
// The snapshot is a multisite install: install.db and sites/<id>/site.db.
// Usage: npx tsx scripts/publish-kit.ts <kit-key> <output-dir>
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { newId } from '../shared/ids'
import { SITE_KITS, type SiteKit } from '../shared/kits'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { hashPassword } from '../server/services/auth'
import type { ActingAs } from '../server/services/context'
import { assertCurrentLink } from '../server/services/demo-sandbox'
import { applyKit } from '../server/services/kits/apply'
import { openInstallDb } from '../server/services/multisite/phase1'
import { v2SitePaths } from '../server/services/multisite/site-paths'
import { provisionSite } from '../server/services/multisite/sites'
import { setMultisite } from '../server/services/multisite/state'
import { SitePool } from '../server/services/site-pool'

export interface KitSnapshot {
  siteId: string
  siteRoot: string
  mediaDir: string
}

export async function publishKitSnapshot(kit: SiteKit, out: string): Promise<KitSnapshot> {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })

  const now = () => new Date()
  const install = openInstallDb(join(out, 'install.db'))
  const pool = new SitePool({ cap: 2, dataRoot: out, migrations: loadMigrationsFromDir, install, opened: () => null })
  setMultisite({ install, pool, dataRoot: out, rootDomain: 'skewstone.example' })
  const userId = newId('user', now().getTime())
  install
    .prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, ?, ?, 'active', 1, ?, NULL)")
    .run(userId, `${kit.key}-kit@example.com`, `${kit.label} kit`, hashPassword(`${kit.key}-kit-publish`), now().toISOString())
  try {
    const created = provisionSite(install, pool, out, { name: kit.label, slug: kit.key, adminIdentityId: userId, rootDomain: 'skewstone.example', starterTemplates: false, starterSiteParts: false }, { now })
    const paths = v2SitePaths(out, created.siteId)
    const rt = pool.get({ id: created.siteId, slug: created.slug, storageRef: 'v2', status: 'active' })
    const actor: ActingAs = { id: userId, role: 'admin', isOperator: false }
    await applyKit(kit, rt.ctx(now), actor, { mediaDir: paths.media, siteRoot: paths.root })
    rt.handle.sqlite.pragma('wal_checkpoint(TRUNCATE)')
    install.pragma('wal_checkpoint(TRUNCATE)')
    pool.closeAll()
    install.close()
    assertCurrentLink(out)
    console.log(`published ${kit.key}: ${join(paths.root, 'current')}`)
    return { siteId: created.siteId, siteRoot: paths.root, mediaDir: paths.media }
  } catch (error) {
    setMultisite(null)
    pool.closeAll()
    install.close()
    throw error
  } finally {
    setMultisite(null)
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  return import.meta.url === pathToFileURL(resolve(entry)).href
}

if (isDirectRun()) {
  const key = process.argv[2]
  const out = process.argv[3]
  const kit = key ? SITE_KITS[key as keyof typeof SITE_KITS] : undefined
  if (!key || !out || !kit || kit.key !== key) {
    console.error(`Usage: tsx scripts/publish-kit.ts <${Object.keys(SITE_KITS).join('|')}> <output-dir>`)
    process.exit(1)
  }
  await publishKitSnapshot(kit, out)
}
