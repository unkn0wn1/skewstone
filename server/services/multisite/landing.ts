// Where a signed-in person starts. Sign-in is one login for the install: they start on the site the request's own
// domain belongs to if they can open it, else the oldest site they can open.
import type Database from 'better-sqlite3'
import { resolveHost } from './hosts'
import { sitesFor } from './sites'

export function landingSlug(install: Database.Database, identityId: string, isOperator: boolean, host: string | null | undefined, rootDomain: string | null): string | null {
  const choices = sitesFor(install, identityId, isOperator)
  const here = resolveHost(install, host, { rootDomain })
  const onHost = choices.find((s) => s.id === here?.siteId)
  if (onHost) return onHost.slug
  if (!choices.length) return null
  const ids = choices.map((s) => s.id)
  const row = install.prepare(`SELECT slug FROM sites WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at, id LIMIT 1`).get(...ids) as { slug: string } | undefined
  return row?.slug ?? null
}

/** The site a short address opens for this session: the last one they opened, if they still can, else the landing site. */
export function aliasSlug(install: Database.Database, identityId: string, isOperator: boolean, host: string | null | undefined, rootDomain: string | null, lastSiteId: string | null): string | null {
  if (lastSiteId) {
    const last = sitesFor(install, identityId, isOperator).find((s) => s.id === lastSiteId)
    if (last) return last.slug
  }
  return landingSlug(install, identityId, isOperator, host, rootDomain)
}
