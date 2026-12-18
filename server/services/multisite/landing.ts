// Where a signed-in person starts. Sign-in is one login for the install, so it does not pin them to site #1: they start
// on the site the request's own domain belongs to if they can open it, else the first site they can open (site #1 first).
import type Database from 'better-sqlite3'
import { resolveHost } from './hosts'
import { sitesFor } from './sites'

export function landingSlug(install: Database.Database, identityId: string, isOperator: boolean, host: string | null | undefined, rootDomain: string | null): string | null {
  const choices = sitesFor(install, identityId, isOperator)
  const here = resolveHost(install, host, { rootDomain })
  return (choices.find((s) => s.id === here?.siteId) ?? choices[0])?.slug ?? null
}

/** The site a short address opens for this session: the last one they opened, if they still can, else the landing site. */
export function aliasSlug(install: Database.Database, identityId: string, isOperator: boolean, host: string | null | undefined, rootDomain: string | null, lastSiteId: string | null): string | null {
  if (lastSiteId) {
    const last = sitesFor(install, identityId, isOperator).find((s) => s.id === lastSiteId)
    if (last) return last.slug
  }
  return landingSlug(install, identityId, isOperator, host, rootDomain)
}
