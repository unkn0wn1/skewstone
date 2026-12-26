// A person who is signed in but has no role on the site a request names (for example, a member of one other site only).
// The session reads, /auth/me and the site list, still answer for them so the builder can send them to a site they can open.
// Everything else sees no actor on that site and refuses.
import type { Capabilities } from '../../../shared/capabilities'
import { useMultisite } from './state'
import { aliasSlug, landingSlug } from './landing'
import { sitesFor } from './sites'

export interface SessionIdentity { id: string; name: string; email: string }

/** What the middleware found: a signed-in person who may use the builder but has no role on this site. */
export function identityOf(context: Record<string, unknown>): SessionIdentity | undefined {
  return context.identity as SessionIdentity | undefined
}

export const NO_SITES_MESSAGE = "You're signed in, but you haven't been added to any sites yet. Ask an operator or a site admin to add you."

export function identitySession(who: SessionIdentity, host: string | null | undefined, lastSiteId: string | null = null) {
  const ms = useMultisite()
  const sites = ms ? sitesFor(ms.install, who.id, false) : []
  const capabilities: Capabilities = []
  return {
    user: { id: who.id, name: who.name, email: who.email, role: 'none' as const, isOperator: false },
    site: null,
    sites,
    // Signed in, but on no site: the builder shows this instead of an error or a site.
    noSitesMessage: sites.length ? null : NO_SITES_MESSAGE,
    landing: ms ? landingSlug(ms.install, who.id, false, host, ms.rootDomain) : null,
    alias: ms ? aliasSlug(ms.install, who.id, false, host, ms.rootDomain, lastSiteId) : null,
    capabilities,
    aiAvailable: false,
  }
}
