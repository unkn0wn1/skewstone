// Stage 8: whole-install demo sandboxes. A multisite golden (install.db, site #1, and a second site) is copied whole
// for each visitor, so each visitor has a private install: their own sign-in, roles, site list and sites.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hashPassword } from '../../server/services/auth'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { ensureSandboxMultisite } from '../../server/services/demo-multisite'
import { closeDemoSandboxes, openOrMint, runInSandbox, writeGoldenChecksum, type Sandbox } from '../../server/services/demo-sandbox'
import { openInstallDb } from '../../server/services/multisite/phase1'
import { principalOnSite } from '../../server/services/multisite/principal'
import { provisionSite, sitesFor } from '../../server/services/multisite/sites'
import { setMultisite, useMultisite } from '../../server/services/multisite/state'
import { v2SitePaths } from '../../server/services/multisite/site-paths'
import { SitePool } from '../../server/services/site-pool'
import { newId } from '../../shared/ids'

const roots: string[] = []
afterEach(() => {
  closeDemoSandboxes()
  vi.unstubAllEnvs()
  for (const dir of roots.splice(0)) {
    spawnSync('chmod', ['-R', 'u+w', dir])
    rmSync(dir, { recursive: true, force: true })
  }
})

function multisiteGolden(): { root: string; userId: string } {
  const root = join(tmpdir(), `sb-demo-ms-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  roots.push(root)
  const golden = join(root, 'golden')
  mkdirSync(golden, { recursive: true })
  const now = () => new Date()
  const install = openInstallDb(join(golden, 'install.db'))
  const userId = newId('user', now().getTime())
  install.prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, 'Demo', ?, 'active', 1, ?, NULL)").run(userId, 'demo@example.org', hashPassword('a-long-test-password'), now().toISOString())
  const pool = new SitePool({ cap: 4, dataRoot: golden, migrations: loadMigrationsFromDir, install, opened: () => null })
  setMultisite({ install, pool, dataRoot: golden, rootDomain: 'skewstone.com' })
  const first = provisionSite(install, pool, golden, { name: 'Riverside', slug: 'riverside', adminIdentityId: userId, rootDomain: 'skewstone.com' }, { now })
  provisionSite(install, pool, golden, { name: 'Lumenvale Group', slug: 'lumenvale', adminIdentityId: userId, rootDomain: 'skewstone.com' }, { now })
  for (const id of [first.siteId, ...((install.prepare("SELECT id FROM sites WHERE slug = 'lumenvale'").pluck().all() as string[]) )]) {
    const rootDir = v2SitePaths(golden, id).root
    mkdirSync(join(rootDir, 'releases', 'rel1'), { recursive: true })
    writeFileSync(join(rootDir, 'releases', 'rel1', 'index.html'), '<title>Site</title>\n')
    symlinkSync(join('releases', 'rel1'), join(rootDir, 'current'))
  }
  pool.closeAll()
  install.pragma('wal_checkpoint(TRUNCATE)')
  install.close()
  setMultisite(null)
  writeGoldenChecksum(golden)
  vi.stubEnv('SITEBUILDER_DEMO_ROOT', root)
  return { root, userId }
}

function slugsIn(sandbox: Sandbox, userId: string): string[] {
  return runInSandbox(sandbox, () => sitesFor(useMultisite()!.install, userId, true).map((s) => s.slug))
}

describe('whole-install demo sandboxes', () => {
  beforeEach(() => {
    vi.stubEnv('SITEBUILDER_SITES_ROOT_DOMAIN', 'skewstone.com')
  })

  it('gives each visitor their own install with both sites, and the demo person is operator there', () => {
    const { userId } = multisiteGolden()
    const minted = openOrMint(null)
    if (!minted.ok) throw new Error('demo full')
    const sandbox = minted.sandbox
    const ms = ensureSandboxMultisite(sandbox)!
    expect(ms.dataRoot).toBe(sandbox.root)
    expect(sandbox.siteId).toBeTruthy()
    expect(existsSync(join(sandbox.root, 'sitebuilder.db'))).toBe(false)
    expect(slugsIn(sandbox, userId).sort()).toEqual(['lumenvale', 'riverside'])
    for (const site of ms.install.prepare('SELECT id FROM sites').all() as { id: string }[]) expect(principalOnSite(ms.install, userId, site.id)?.isOperator).toBe(true)
    // Outside a sandbox there is no process-wide install on the demo.
    expect(useMultisite()).toBeNull()
  })

  it('keeps one visitor’s sites and sign-ins away from another’s and from the golden', () => {
    const { root, userId } = multisiteGolden()
    const a = openOrMint(null)
    const b = openOrMint(null)
    if (!a.ok || !b.ok) throw new Error('demo full')
    const msA = ensureSandboxMultisite(a.sandbox)!
    ensureSandboxMultisite(b.sandbox)
    runInSandbox(a.sandbox, () => provisionSite(msA.install, msA.pool, msA.dataRoot, { name: 'Extra', slug: 'extra', adminIdentityId: userId }))
    expect(slugsIn(a.sandbox, userId)).toContain('extra')
    expect(slugsIn(b.sandbox, userId)).not.toContain('extra')
    const golden = openInstallDb(join(root, 'golden', 'install.db'))
    expect(golden.prepare("SELECT 1 FROM sites WHERE slug = 'extra'").get()).toBeUndefined()
    golden.close()
    expect(existsSync(join(a.sandbox.root, 'sites'))).toBe(true)
  })

  it('a golden with no install.db is not opened, and the copy has no classic site file', () => {
    const { root } = multisiteGolden()
    expect(existsSync(join(root, 'golden', 'sitebuilder.db'))).toBe(false)
    rmSync(join(root, 'golden', 'install.db'))
    writeGoldenChecksum(join(root, 'golden'))
    expect(() => openOrMint(null)).toThrow(/golden snapshot is missing/i)
  })
})
