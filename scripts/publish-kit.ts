// Publish one site kit to a directory, for the quality checks. Not the public demo.
// Usage: npx tsx scripts/publish-kit.ts <kit-key> <output-dir>
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { SITE_KITS, type SiteKit } from '../shared/kits'
import { openDb } from '../server/db/client'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { createUser } from '../server/services/auth'
import type { ActingAs, ServiceCtx } from '../server/services/context'
import { assertCurrentLink } from '../server/services/demo-sandbox'
import { linkInstall } from '../server/services/install-db'
import { applyKit } from '../server/services/kits/apply'
import { openInstallDb, syncInstallFromSite } from '../server/services/multisite/phase1'
import { setMultisite } from '../server/services/multisite/state'
import { createSite } from '../server/services/site'
import { SitePool } from '../server/services/site-pool'

export async function publishKitSnapshot(kit: SiteKit, out: string): Promise<void> {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const mediaDir = join(out, 'media')
  const siteRoot = join(out, 'site')
  mkdirSync(mediaDir, { recursive: true })
  mkdirSync(siteRoot, { recursive: true })

  const now = () => new Date()
  const handle = openDb(join(out, 'sitebuilder.db'), loadMigrationsFromDir())
  const install = openInstallDb(join(out, 'install.db'))
  linkInstall(handle.db, install)
  const registry = createDefaultRegistry()
  const siteId = createSite(
    { db: handle.db, registry, now },
    {
      name: kit.label,
      primaryDomain: `${kit.key}.skewstone.example`,
      settings: kit.content.settings,
    },
  )
  const ctx: ServiceCtx = { db: handle.db, siteId, registry, now }
  const { user } = createUser(ctx, {
    email: `${kit.key}-kit@example.com`,
    name: `${kit.label} kit`,
    role: 'admin',
    isOperator: true,
    password: `${kit.key}-kit-publish`,
  })
  syncInstallFromSite(handle.sqlite, install, { now, skipSessions: true })
  const pool = new SitePool({ cap: 2, dataRoot: out, migrations: loadMigrationsFromDir, install, legacy: () => null })
  setMultisite({ install, pool, dataRoot: out, legacySiteId: siteId, rootDomain: 'skewstone.example' })
  const actor: ActingAs = { id: user.id, role: 'admin', isOperator: false }
  try {
    await applyKit(kit, ctx, actor, {
      mediaDir,
      siteRoot,
      overrideReason: 'Quality snapshot of starter text. Figures marked TBC are not live totals.',
    })
  } finally {
    setMultisite(null)
  }
  install.pragma('wal_checkpoint(TRUNCATE)')
  install.close()
  handle.sqlite.pragma('wal_checkpoint(TRUNCATE)')
  handle.sqlite.close()
  assertCurrentLink(out)
  console.log(`published ${kit.key}: ${join(siteRoot, 'current')}`)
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
