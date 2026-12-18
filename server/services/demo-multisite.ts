// Whole-install demo sandboxes. A golden holds install.db and every site under sites/<id>/. Each visitor's sandbox
// is a copy of all of it, so sign-in, roles, the site switcher and every site are theirs alone. This opens that
// install for a sandbox; useMultisite() returns it while a request runs in the sandbox.
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { demoRootDomain } from './demo-hosts'
import { demoMigrationFiles, type Sandbox } from './demo-sandbox'
import type { Multisite } from './multisite/state'
import { SitePool } from './site-pool'
import { SiteRuntime } from './site-runtime'

/** Open (once) the install a sandbox carries. Returns null only when install.db has no site. */
export function ensureSandboxMultisite(sandbox: Sandbox): Multisite | null {
  if (sandbox.multisite !== undefined) return sandbox.multisite
  const install = sandbox.install
  if (!install.prepare('SELECT 1 FROM sites LIMIT 1').get()) return (sandbox.multisite = null)
  const legacy = new SiteRuntime(sandbox.siteId, { db: sandbox.dbPath, media: sandbox.mediaPath, root: sandbox.sitePath }, sandbox.handle, createDefaultRegistry())
  const pool = new SitePool({
    cap: 4,
    dataRoot: sandbox.root,
    migrations: demoMigrationFiles,
    install,
    opened: () => {
      // Site #1 uses the sandbox's own plugin registry once it is loaded.
      if (sandbox.plugins) legacy.registry = sandbox.plugins.registry
      return legacy
    },
  })
  sandbox.multisite = { install, pool, dataRoot: sandbox.root, rootDomain: demoRootDomain() }
  return sandbox.multisite
}
