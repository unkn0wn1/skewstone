// Tokens across the install, for an operator. A pin cuts the list. Pause and revoke stay update_token and revoke_token.
import { listActiveSiteIds, listAllTokens, listIdentities, listSitesNamed } from '../repos/identities'
import { installDb } from '../repos/install-link'
import type { Principal } from './agent/principal'
import { tokenSummary } from './agent/tokens'
import { tokenById } from './agent/token-store'
import type { ServiceCtx } from './context'
import { tokenSitePin } from './token-pin'

function parseSiteIds(raw: string | null): string[] | null {
  if (raw == null) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : null
  } catch {
    return null
  }
}

function intersects(siteIds: string[] | null, pin: string[]): boolean {
  if (!siteIds) return true
  return siteIds.some((id) => pin.includes(id))
}

export function listTokensAcrossSites(ctx: ServiceCtx, principal: Principal) {
  const install = installDb(ctx.db)
  const pin = tokenSitePin(ctx, principal)
  const owners = new Map(listIdentities(install).map((person) => [person.id, person]))
  const sites = listSitesNamed(install)
  const rows = listAllTokens(install).filter((row) => {
    if (!pin) return true
    const siteIds = parseSiteIds(row.siteIds)
    if (siteIds) return intersects(siteIds, pin)
    const owner = owners.get(row.ownerUserId)
    if (!owner) return false
    if (owner.platformOperator) return true
    return listActiveSiteIds(install, owner.id).some((siteId) => pin.includes(siteId))
  })
  return {
    tokens: rows.map((row) => {
      const full = tokenById(install, row.id)!
      const owner = owners.get(row.ownerUserId)
      const siteIds = full.siteIds
      return {
        ...tokenSummary(full, ctx.now()),
        ownerName: owner?.name ?? row.ownerUserId,
        ownerEmail: owner?.email ?? null,
        sites: siteIds ? sites.filter((site) => siteIds.includes(site.id)).map(({ id, slug, name }) => ({ id, slug, name })) : null,
      }
    }),
  }
}
