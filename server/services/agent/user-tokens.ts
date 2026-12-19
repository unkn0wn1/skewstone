// AI tokens belong to a person (Spencer, 3 Dec 2026 16:35): a token acts as its owner, with the owner's role on the
// site, and stops when the owner is deactivated or loses the site. Admins issue, regenerate and revoke for anyone;
// people do it for themselves, and a token can do whatever its owner can, minting included (Spencer, 7 Dec 2026).
// Secrets are stored hashed and shown once, to whoever made them.
import { randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { users } from '../../db/schema'
import { audit } from '../audit'
import { sha256 } from '../auth'
import { inTx, type ActingAs, type ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'
import { can } from '../../../shared/roles'
import { currentSandbox } from '../demo-sandbox'
import { installOf } from '../install-db'
import { refuseAppConnectionMint } from '../oauth/token-rules'
import { decideTokenExpiry } from './token-expiry'
import { createAgentToken, ownerIsOperator, requireAgentToken, requireCallerCovers, requireCanActAs, requireOverReach, requireTokenAdmin, tokenReach, tokenSummary, TOKEN_PREFIX } from './tokens'
import { setToken, tokenById, tokensOnSite } from './token-store'

function requireUserTokensAccess(ctx: ServiceCtx, actor: ActingAs, userId: string) {
  if (userId !== actor.id && !can(actor, 'settings.manage')) throw forbidden('Only admins can manage other people\'s AI tokens.')
  const user = ctx.db.select().from(users).where(and(eq(users.id, userId), eq(users.siteId, ctx.siteId))).get()
  if (!user) throw notFound('That user')
  return user
}

/** A person's tokens that are not revoked, newest first. Metadata only. */
export function listUserTokens(ctx: ServiceCtx, actor: ActingAs, userId: string) {
  requireUserTokensAccess(ctx, actor, userId)
  return tokensOnSite(installOf(ctx), ctx.siteId)
    .filter((t) => t.ownerUserId === userId && t.status !== 'revoked')
    .map((t) => tokenSummary(t, ctx.now()))
}

/** Issue a token for a person. Draft access (their role, drafts and publish as they could) unless read is asked for. */
export function issueUserToken(ctx: ServiceCtx, actor: ActingAs, userId: string, input: { name?: string; access?: 'read' | 'draft' }) {
  const user = requireUserTokensAccess(ctx, actor, userId)
  if (user.status !== 'active') throw new AppError('invalid_state', user.status === 'invited' ? 'This person has not accepted their invite yet. Create them active instead, or wait.' : 'This person is deactivated. Reactivate them first.')
  return createAgentToken(ctx, actor, { name: (input.name?.trim() || `${user.name}'s AI`).slice(0, 80), access: input.access ?? 'draft', ownerUserId: userId, rules: [] } as never)
}

/** New secret for the same token: the old one stops at once; name, access, rules and limits stay. */
export function regenerateAgentToken(ctx: ServiceCtx, actor: ActingAs, id: string) {
  refuseAppConnectionMint(actor.agent ? tokenById(installOf(ctx), actor.agent.tokenId) : null)
  const token = requireAgentToken(ctx, id)
  if (token.kind === 'oauth') throw new AppError('invalid_state', 'This is an app connection. Disconnect it and connect the app again.')
  requireTokenAdmin(actor, token)
  // As with create_token: a token needs an admin or operator owner to get a secret back.
  if (actor.agent && !can(actor, 'settings.manage')) throw forbidden('Only an admin or operator token can rotate tokens.')
  requireCanActAs(ctx, actor, { id: token.ownerUserId })
  if (token.status === 'revoked') throw new AppError('invalid_state', 'This token was revoked. Issue a new one.')
  if (decideTokenExpiry(ctx.now(), token.expiresAt).expired) throw new AppError('invalid_state', 'This token has expired. Set a new expiry first (update_token), or make a new one.')
  // A token held back by deny rules must not pick up a wider one's secret: it may rotate itself only.
  if (actor.agent && actor.agent.tokenId !== id) {
    const caller = tokenById(installOf(ctx), actor.agent.tokenId)
    if (caller && Array.isArray(caller.rules) && caller.rules.length) throw forbidden('A token with deny rules can only rotate itself. Ask the person to rotate this one in Settings, Agents.')
  }
  if (currentSandbox()) throw new AppError('invalid_state', 'Demo tokens cannot be regenerated. Make a new one.')
  // Whoever rotates sees the new secret. For someone else's token: act as the owner on every site it reaches, and an
  // unlimited token is pinned to those sites, so the secret never covers a site the owner joins later. An operator's
  // token is not pinned: it follows that person, and only another operator can rotate it (requireCanActAs).
  const install = installOf(ctx)
  const reach = tokenReach(install, token)
  const pin = token.ownerUserId !== actor.id && token.siteIds === null && !ownerIsOperator(install, token.ownerUserId) ? reach : undefined
  if (token.ownerUserId !== actor.id) requireOverReach(ctx, actor, token.ownerUserId, reach, true)
  requireCallerCovers(ctx, actor, pin ?? token.siteIds)
  const secret = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
  inTx(ctx, () => {
    setToken(install, id, { secretHash: sha256(secret), prefix: secret.slice(0, TOKEN_PREFIX.length + 4), lastUsedAt: null, lastUsedIp: null, ...(pin ? { siteIds: pin } : {}) })
    audit(ctx, actor, 'agent.token.regenerated', { type: 'agent_token', id }, { name: token.name, ownerUserId: token.ownerUserId })
  })
  return { token: tokenSummary(requireAgentToken(ctx, id), ctx.now()), secret }
}

/** "Token name (Owner name)" by token id, for the activity and changes lists. */
export function tokenLabels(ctx: ServiceCtx): Map<string, string> {
  const owners = new Map(ctx.db.select({ id: users.id, name: users.name }).from(users).where(eq(users.siteId, ctx.siteId)).all().map((u) => [u.id, u.name]))
  return new Map(tokensOnSite(installOf(ctx), ctx.siteId).map((t) => [t.id, owners.get(t.ownerUserId) ? `${t.name} (${owners.get(t.ownerUserId)})` : t.name]))
}
