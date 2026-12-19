// Link a provider subject to an install identity. JIT is a per-provider switch, default off.
import { findIdentity, findIdentityByEmail, insertIdentity, setIdentityStatus, type IdentityRow } from '../../repos/identities'
import { findIdentityLink, findIdentityLinkForProvider, insertIdentityLink } from '../../repos/identity-links'
import { insertInstallAudit } from '../../repos/install-audit'
import type { OidcProviderRow } from '../../repos/oidc-providers'
import { newId } from '../../../shared/ids'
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

function writeLink(ctx: ServiceCtx, provider: OidcProviderRow, issuer: string, trusted: TrustedIdentity, identityId: string): void {
  insertIdentityLink(installOf(ctx), {
    identityId,
    providerId: provider.id,
    issuer,
    subject: trusted.subject,
    emailAtLink: trusted.email,
    linkedAt: ctx.now().toISOString(),
  })
}

function activateInvited(ctx: ServiceCtx, row: IdentityRow): IdentityRow {
  if (row.status !== 'invited') return row
  setIdentityStatus(installOf(ctx), row.id, 'active')
  return { ...row, status: 'active' }
}

function jitName(email: string): string {
  const local = email.split('@')[0]?.trim() || email
  return local.slice(0, 100)
}

/** Create a site-less identity. Never grants a role, a membership, or the operator flag. */
function createJitIdentity(ctx: ServiceCtx, provider: OidcProviderRow, issuer: string, trusted: TrustedIdentity): SignedInPerson {
  const install = installOf(ctx)
  const existing = findIdentityByEmail(install, trusted.email)
  if (existing) {
    throw new Error('JIT must not create an identity for an email that already exists.')
  }
  const id = newId('user', ctx.now().getTime())
  const name = jitName(trusted.email)
  insertIdentity(install, { id, email: trusted.email, name, status: 'active', createdAt: ctx.now().toISOString() })
  writeLink(ctx, provider, issuer, trusted, id)
  insertInstallAudit(install, {
    at: ctx.now().toISOString(),
    actorIdentityId: id,
    siteId: ctx.siteId,
    action: 'auth.oidc_jit',
    detail: JSON.stringify({ providerId: provider.id }),
  })
  return { id, name, email: trusted.email }
}

/**
 * `(issuer, subject)` wins. First sign-in links an invited or active identity whose verified email matches.
 * An invited identity becomes active with no password. Unknown email is refused unless this provider may create accounts.
 */
export function linkOidcIdentity(ctx: ServiceCtx, provider: OidcProviderRow, issuer: string, trusted: TrustedIdentity): { ok: true; person: SignedInPerson } | { ok: false; reason: LinkFail } {
  const install = installOf(ctx)
  const existing = findIdentityLink(install, issuer, trusted.subject)
  if (existing) {
    const row = findIdentity(install, existing.identityId)
    if (!row) return { ok: false, reason: 'unknown' }
    const inactive = refuseInactive(row)
    if (inactive) return { ok: false, reason: inactive }
    return { ok: true, person: personOf(activateInvited(ctx, row)) }
  }
  const byEmail = findIdentityByEmail(install, trusted.email)
  if (!byEmail) {
    if (!provider.createAccounts) return { ok: false, reason: 'unknown' }
    return { ok: true, person: createJitIdentity(ctx, provider, issuer, trusted) }
  }
  const inactive = refuseInactive(byEmail)
  if (inactive) return { ok: false, reason: inactive }
  const already = findIdentityLinkForProvider(install, byEmail.id, provider.id)
  if (already) return { ok: false, reason: 'conflict' }
  writeLink(ctx, provider, issuer, trusted, byEmail.id)
  return { ok: true, person: personOf(activateInvited(ctx, byEmail)) }
}
