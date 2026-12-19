// Link a provider subject to an install identity. JIT stays off in this change.
import { findIdentity, findIdentityByEmail, setIdentityStatus, type IdentityRow } from '../../repos/identities'
import { findIdentityLink, findIdentityLinkForProvider, insertIdentityLink } from '../../repos/identity-links'
import type { OidcProviderRow } from '../../repos/oidc-providers'
import { installOf } from '../install-db'
import type { ServiceCtx } from '../context'
import type { SignedInPerson } from '../sign-in'
import type { TrustedIdentity } from './claims'

export type LinkFail = 'deactivated' | 'unknown' | 'conflict'

function personOf(row: IdentityRow): SignedInPerson {
  return { id: row.id, name: row.name, email: row.email }
}

function refuseInactive(row: IdentityRow): LinkFail | null {
  if (row.status === 'deactivated') return 'deactivated'
  return null
}

/**
 * `(issuer, subject)` wins. First sign-in links an invited or active identity whose verified email matches.
 * An invited identity becomes active with no password. Unknown email is refused. No membership is written.
 */
export function linkOidcIdentity(ctx: ServiceCtx, provider: OidcProviderRow, issuer: string, trusted: TrustedIdentity): { ok: true; person: SignedInPerson } | { ok: false; reason: LinkFail } {
  const install = installOf(ctx)
  const existing = findIdentityLink(install, issuer, trusted.subject)
  if (existing) {
    const row = findIdentity(install, existing.identityId)
    if (!row) return { ok: false, reason: 'unknown' }
    const inactive = refuseInactive(row)
    if (inactive) return { ok: false, reason: inactive }
    if (row.status === 'invited') setIdentityStatus(install, row.id, 'active')
    return { ok: true, person: personOf({ ...row, status: 'active' }) }
  }
  const byEmail = findIdentityByEmail(install, trusted.email)
  if (!byEmail) return { ok: false, reason: 'unknown' }
  const inactive = refuseInactive(byEmail)
  if (inactive) return { ok: false, reason: inactive }
  const already = findIdentityLinkForProvider(install, byEmail.id, provider.id)
  if (already) return { ok: false, reason: 'conflict' }
  insertIdentityLink(install, {
    identityId: byEmail.id,
    providerId: provider.id,
    issuer,
    subject: trusted.subject,
    emailAtLink: trusted.email,
    linkedAt: ctx.now().toISOString(),
  })
  if (byEmail.status === 'invited') setIdentityStatus(install, byEmail.id, 'active')
  return { ok: true, person: personOf({ ...byEmail, status: 'active' }) }
}
