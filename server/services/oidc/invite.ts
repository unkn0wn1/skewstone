// Invite-by-SSO: the transaction holds the invite token hash. The provider email must match the invite.
import { findAuthToken, markAuthTokenUsed } from '../../repos/auth-tokens'
import { findIdentity, setIdentityStatus } from '../../repos/identities'
import { findIdentityLink, findIdentityLinkForProvider, insertIdentityLink } from '../../repos/identity-links'
import { insertInstallAudit } from '../../repos/install-audit'
import type { OidcProviderRow } from '../../repos/oidc-providers'
import { LINK_GONE, sha256 } from '../auth'
import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { installOf } from '../install-db'
import type { SignedInPerson } from '../sign-in'
import type { TrustedIdentity } from './claims'
import type { LinkFail } from './link'

export const INVITE_MISMATCH = 'That company account does not match this invite. Sign in with the invited email, or ask for a new invite.'

export type InviteFail = LinkFail | 'invite' | 'invite_mismatch'

function usableInvite(ctx: ServiceCtx, hash: string): { identityId: string; email: string; name: string; status: string } | null {
  const token = findAuthToken(installOf(ctx), hash)
  if (!token || token.purpose !== 'invite' || token.usedAt || token.expiresAt < ctx.now().toISOString()) return null
  const person = findIdentity(installOf(ctx), token.identityId)
  if (!person || person.status === 'deactivated') return null
  return { identityId: person.id, email: person.email, name: person.name, status: person.status }
}

/** Hash a raw invite token after checking the link still works. */
export function inviteTokenHashForStart(ctx: ServiceCtx, raw: string): string {
  const hash = sha256(raw)
  if (!usableInvite(ctx, hash)) throw new AppError('validation_failed', LINK_GONE)
  return hash
}

function personOf(id: string, name: string, email: string): SignedInPerson {
  return { id, name, email }
}

/**
 * Finish an invite started with a provider. Email must equal the invited email.
 * Does not link a different email to the invite, and does not create a second account.
 */
export function acceptInviteByOidc(
  ctx: ServiceCtx,
  provider: OidcProviderRow,
  issuer: string,
  trusted: TrustedIdentity,
  inviteHash: string,
): { ok: true; person: SignedInPerson } | { ok: false; reason: InviteFail } {
  const invite = usableInvite(ctx, inviteHash)
  if (!invite) return { ok: false, reason: 'invite' }
  if (trusted.email !== invite.email) return { ok: false, reason: 'invite_mismatch' }
  const install = installOf(ctx)
  const existing = findIdentityLink(install, issuer, trusted.subject)
  if (existing && existing.identityId !== invite.identityId) return { ok: false, reason: 'conflict' }
  const row = findIdentity(install, invite.identityId)
  if (!row) return { ok: false, reason: 'unknown' }
  if (row.status === 'deactivated') return { ok: false, reason: 'deactivated' }
  if (!existing) {
    const already = findIdentityLinkForProvider(install, row.id, provider.id)
    if (already) return { ok: false, reason: 'conflict' }
    insertIdentityLink(install, {
      identityId: row.id,
      providerId: provider.id,
      issuer,
      subject: trusted.subject,
      emailAtLink: trusted.email,
      linkedAt: ctx.now().toISOString(),
    })
  }
  markAuthTokenUsed(install, inviteHash, ctx.now().toISOString())
  if (row.status === 'invited') setIdentityStatus(install, row.id, 'active')
  insertInstallAudit(install, {
    at: ctx.now().toISOString(),
    actorIdentityId: row.id,
    siteId: ctx.siteId,
    action: 'auth.oidc_invite',
    detail: JSON.stringify({ providerId: provider.id }),
  })
  return { ok: true, person: personOf(row.id, row.name, row.email) }
}
