// Start company sign-in: store the transaction, return the issuer authorization URL.
import { findOidcProvider } from '../../repos/oidc-providers'
import { deleteExpiredOidcTransactions, insertOidcTransaction } from '../../repos/oidc-transactions'
import { safeNext } from '../../../shared/safe-next'
import { demoMode } from '../demo-mode'
import { AppError } from '../errors'
import { installOf } from '../install-db'
import type { ServiceCtx } from '../context'
import { sha256 } from '../auth'
import { oidcCallbackUrl, readOidcClientSecret } from './providers'
import { authorizationRedirect, newOidcSecrets, oidcClientFor } from './client'
import { inviteTokenHashForStart } from './invite'

const TTL_MS = 10 * 60_000

export async function startOidcSignIn(ctx: ServiceCtx, input: { providerId: string; next?: string; invite?: string }): Promise<{ url: string; binder: string }> {
  if (demoMode()) throw new AppError('not_found', 'Not found.')
  const redirectUri = oidcCallbackUrl()
  if (!redirectUri) throw new AppError('not_set_up', 'SITEBUILDER_ORIGIN is not set, so company sign-in cannot start.')
  const provider = findOidcProvider(installOf(ctx), input.providerId)
  if (!provider || !provider.enabled) throw new AppError('not_found', 'That sign-in provider is not available.')
  const secret = readOidcClientSecret(ctx, provider.id)
  if (!secret) throw new AppError('not_set_up', 'This sign-in provider has no client secret stored.')
  const inviteTokenHash = input.invite ? inviteTokenHashForStart(ctx, input.invite) : null
  const handle = await oidcClientFor(provider, secret)
  const secrets = newOidcSecrets()
  const now = ctx.now()
  deleteExpiredOidcTransactions(installOf(ctx), now.toISOString())
  insertOidcTransaction(installOf(ctx), {
    state: secrets.state,
    providerId: provider.id,
    nonce: secrets.nonce,
    pkceVerifier: secrets.verifier,
    nextPath: safeNext(input.next),
    inviteTokenHash,
    binderHash: sha256(secrets.binder),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + TTL_MS).toISOString(),
  })
  const url = await authorizationRedirect(handle, {
    redirectUri,
    scopes: provider.scopes,
    state: secrets.state,
    nonce: secrets.nonce,
    verifier: secrets.verifier,
  })
  return { url, binder: secrets.binder }
}
