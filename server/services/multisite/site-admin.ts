// The site switcher and Settings, Sites, for every principal (ADR 0031): a person's session and their token see the
// same list and may create a site on the same terms. The list is the person's, not the token's, so a token limited to
// some sites still lists every site its owner can open.
import type { ActingAs } from '../context'
import { AppError, forbidden } from '../errors'
import { syncEdgeConfig } from './edge-sync'
import { provisionSite, sitesFor, type SiteChoice } from './sites'
import { useMultisite } from './state'

/** The sites this person can switch to (every active site for a platform operator). Empty without multisite. */
export function listSitesFor(actor: ActingAs): { sites: SiteChoice[] } {
  const ms = useMultisite()
  return { sites: ms ? sitesFor(ms.install, actor.id, actor.isOperator) : [] }
}

/** Provision a site; the operator who asked becomes its first admin. */
export function createSiteAs(actor: ActingAs, input: { name: string; slug?: string }): { siteId: string; slug: string } {
  if (!actor.isOperator) throw forbidden('Only a platform operator can create sites.')
  const ms = useMultisite()
  if (!ms) throw new AppError('not_set_up', 'Multisite is not switched on for this builder.')
  const created = provisionSite(ms.install, ms.pool, ms.dataRoot, { name: input.name, slug: input.slug, adminIdentityId: actor.id, rootDomain: ms.rootDomain })
  syncEdgeConfig(ms)
  return created
}
