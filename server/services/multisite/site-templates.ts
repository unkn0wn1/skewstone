// A new site from a kit. Provisioning runs first (slug, files, first admin, built-in address). The kit is applied
// next and published, and only then is the site visible. A page that fails a blocking check stays a draft and is
// listed on the result; the rest are published. Any other failure discards the site and keeps a tombstone.
// The kit keys are the ones in SITE_KITS. `riverside` and `lumenvale` are also the old template names (see SITE_KIT_ALIASES).
import type Database from 'better-sqlite3'
import { resolveSiteKit, unknownKitMessage } from '../../../shared/kits'
import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { applyKit, type HeldKitPage } from '../kits/apply'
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
}

const BARE_CREATE = new Set(['Fix these before publishing.', 'There are problems to fix first.', 'Invalid request.'])

/** A create that failed, in words a person can act on. The site has already been discarded. */
function siteCreateError(kit: string, error: unknown): AppError {
  const fromApp = error instanceof AppError ? error : null
  const fieldText = fromApp?.fields?.map((field) => (field.path ? `${field.path}: ${field.message}` : field.message)).join('; ')
  const raw = fromApp && !BARE_CREATE.has(fromApp.message)
    ? fromApp.message
    : fieldText || (error instanceof Error && error.message ? error.message : 'The kit could not be applied.')
  const inner = /[.!?]$/.test(raw) ? raw : `${raw}.`
  const fields = fromApp?.fields?.length ? fromApp.fields : [{ path: 'kit', message: inner }]
  const code = fromApp && fromApp.code !== 'validation_failed' ? fromApp.code : 'validation_failed'
  return new AppError(code, `The ${kit} site was not created. ${inner} Nothing from this attempt was kept.`, fields, fromApp?.extra)
}

/** Create a site from a kit. Returns the new site's id, slug, and any pages left as drafts. */
export async function provisionFromKit(
  install: Database.Database,
  pool: SitePool,
  dataRoot: string,
  input: KitSiteInput,
  opts: { now?: () => Date } = {},
): Promise<{ siteId: string; slug: string; drafts: HeldKitPage[] }> {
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
      // applyKit creates the header, footer, main menu and banner. Seeding them here would hit the unique key.
      starterSiteParts: false,
    },
    { now },
  )
  // Keep the site out of lists and the edge until its look (and pages, when asked) is published.
  install.prepare(`UPDATE sites SET status = 'provisioning' WHERE id = ?`).run(created.siteId)
  try {
    const rt = pool.get({ id: created.siteId, slug: created.slug, storageRef: 'v2', status: 'provisioning' })
    const ctx: ServiceCtx = rt.ctx(now)
    const paths = v2SitePaths(dataRoot, created.siteId)
    const applied = await applyKit(kit, ctx, { id: input.adminIdentityId, role: 'admin', isOperator: false }, {
      mediaDir: paths.media,
      siteRoot: paths.root,
      content,
      // A blocking check keeps that page as a draft. It does not publish past the check, and it does not discard the site.
      holdBlocking: true,
    })
    install.prepare(`UPDATE sites SET status = 'active' WHERE id = ?`).run(created.siteId)
    const detail: Record<string, unknown> = { kit: kit.key, content }
    if (applied.drafts.length) detail.drafts = applied.drafts
    install
      .prepare(`INSERT INTO audit_events (at, actor_identity_id, site_id, action, detail) VALUES (?, ?, ?, 'site.kit_applied', ?)`)
      .run(now().toISOString(), input.adminIdentityId, created.siteId, JSON.stringify(detail))
    return { ...created, drafts: applied.drafts }
  } catch (error) {
    discardSite(install, pool, dataRoot, created.siteId, created.slug, now)
    throw siteCreateError(kit.key, error)
  }
}
