// A new site from a kit. Provisioning runs first (slug, files, first admin, built-in address). The kit is applied
// next and published, and only then is the site visible. A failure in either step discards the site and keeps a tombstone.
// The kit keys are the ones in SITE_KITS. `riverside` and `lumenvale` are also the old template names (see SITE_KIT_ALIASES).
import type Database from 'better-sqlite3'
import { resolveSiteKit, unknownKitMessage } from '../../../shared/kits'
import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { applyKit } from '../kits/apply'
import type { SitePool } from '../site-pool'
import { v2SitePaths } from './site-paths'
import { discardSite, provisionSite } from './sites'

export interface KitSiteInput {
  kit: string
  slug?: string
  name?: string
  /** Default true. False applies the look only. */
  content?: boolean
  adminIdentityId: string
  rootDomain?: string | null
  /** Where the site's "Edit this site" banner points. */
  adminUrl?: string
}

/** Create a site from a kit. Returns the new site's id and slug. */
export async function provisionFromKit(
  install: Database.Database,
  pool: SitePool,
  dataRoot: string,
  input: KitSiteInput,
  opts: { now?: () => Date } = {},
): Promise<{ siteId: string; slug: string }> {
  const kit = resolveSiteKit(input.kit)
  if (!kit) throw new AppError('validation_failed', unknownKitMessage(input.kit), [{ path: 'kit', message: unknownKitMessage(input.kit) }])
  const now = opts.now ?? (() => new Date())
  const content = input.content !== false
  const created = provisionSite(
    install,
    pool,
    dataRoot,
    {
      name: input.name ?? kit.label,
      slug: input.slug,
      adminIdentityId: input.adminIdentityId,
      rootDomain: input.rootDomain,
      // A full kit brings its own page types. Look-only keeps the starter types and skips the kit's pages.
      starterTemplates: !content,
    },
    { now },
  )
  // Keep the site out of lists and the edge until its look (and pages, when asked) is published.
  install.prepare(`UPDATE sites SET status = 'provisioning' WHERE id = ?`).run(created.siteId)
  try {
    const rt = pool.get({ id: created.siteId, slug: created.slug, storageRef: 'v2', status: 'provisioning' })
    const ctx: ServiceCtx = rt.ctx(now)
    const paths = v2SitePaths(dataRoot, created.siteId)
    await applyKit(kit, ctx, { id: input.adminIdentityId, role: 'admin', isOperator: false }, {
      mediaDir: paths.media,
      siteRoot: paths.root,
      adminUrl: input.adminUrl,
      content,
    })
    install.prepare(`UPDATE sites SET status = 'active' WHERE id = ?`).run(created.siteId)
    install
      .prepare(`INSERT INTO audit_events (at, actor_identity_id, site_id, action, detail) VALUES (?, ?, ?, 'site.kit_applied', ?)`)
      .run(now().toISOString(), input.adminIdentityId, created.siteId, JSON.stringify({ kit: kit.key, content }))
    return created
  } catch (error) {
    discardSite(install, pool, dataRoot, created.siteId, created.slug, now)
    throw error
  }
}
