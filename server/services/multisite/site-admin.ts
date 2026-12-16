// The site switcher and Settings, Sites, for every principal (ADR 0031): a person's session and their token see the
// same list and may create a site on the same terms. The list is the person's, not the token's, so a token limited to
// some sites still lists every site its owner can open.
import { can } from '../../../shared/roles'
import type { ActingAs } from '../context'
import { AppError, forbidden } from '../errors'
import type { HeldKitPage } from '../kits/apply'
import { syncEdgeConfig } from './edge-sync'
import { provisionFromKit } from './site-templates'
import { provisionSite, sitesFor, type SiteChoice } from './sites'
import { useMultisite } from './state'

/** The sites this person can switch to (every active site for a platform operator). Empty without multisite. */
export function listSitesFor(actor: ActingAs): { sites: SiteChoice[] } {
  const ms = useMultisite()
  return { sites: ms ? sitesFor(ms.install, actor.id, actor.isOperator) : [] }
}

export interface CreatedSite {
  siteId: string
  slug: string
  /** Set when the site came from a kit. Pages a blocking check left as drafts, with those checks. */
  drafts?: HeldKitPage[]
}

/** Provision a site; the operator who asked becomes its first admin. A kit returns a promise; an empty site returns at once. */
export function createSiteAs(
  actor: ActingAs,
  input: { name: string; slug?: string; kit?: string; content?: boolean },
): CreatedSite | Promise<CreatedSite> {
  if (!can(actor, 'site.create')) throw forbidden('Only a platform operator can create sites.')
  const ms = useMultisite()
  if (!ms) throw new AppError('not_set_up', 'Multisite is not switched on for this builder.')
  if (!input.kit) {
    const created = provisionSite(ms.install, ms.pool, ms.dataRoot, { name: input.name, slug: input.slug, adminIdentityId: actor.id, rootDomain: ms.rootDomain })
    syncEdgeConfig(ms)
    return created
  }
  return provisionFromKit(ms.install, ms.pool, ms.dataRoot, {
    kit: input.kit,
    slug: input.slug,
    name: input.name,
    content: input.content,
    adminIdentityId: actor.id,
    rootDomain: ms.rootDomain,
  }).then((created) => {
    syncEdgeConfig(ms)
    return created
  })
}
