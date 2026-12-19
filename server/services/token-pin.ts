// A token with a named site list cannot widen itself. Reads are cut to the pin; a write names a site in that list.
import { forbidden } from './errors'
import { installOf } from './install-db'
import { tokenById } from './agent/token-store'
import { findIdentity, listActiveSiteIds } from '../repos/identities'
import type { ServiceCtx } from './context'
import type { Principal } from './agent/principal'

export const TOKEN_PINNED = 'This token is limited to named sites.'

/** The token's site list, or null when the caller is a session or a token that follows its owner. */
export function tokenSitePin(ctx: ServiceCtx, principal: Principal): string[] | null {
  if (!principal.tokenId) return null
  return tokenById(installOf(ctx), principal.tokenId)?.siteIds ?? null
}

export function cutToPin<T extends { id: string }>(rows: T[], pin: string[] | null): T[] {
  if (!pin) return rows
  const allowed = new Set(pin)
  return rows.filter((row) => allowed.has(row.id))
}

export function assertSiteInPin(pin: string[] | null, siteId: string): void {
  if (pin && !pin.includes(siteId)) throw forbidden(TOKEN_PINNED)
}

/** Install-wide writes need a token that is not pinned to named sites. */
/** An account-wide change: the person's every site must be in the pin. An operator reaches every site. */
export function assertPinCoversPerson(ctx: ServiceCtx, pin: string[] | null, identityId: string): void {
  if (!pin) return
  const install = installOf(ctx)
  if (findIdentity(install, identityId)?.platformOperator) throw forbidden(TOKEN_PINNED)
  if (listActiveSiteIds(install, identityId).some((siteId) => !pin.includes(siteId))) throw forbidden(TOKEN_PINNED)
}

export function assertUnpinned(pin: string[] | null): void {
  if (pin) throw forbidden(TOKEN_PINNED)
}
