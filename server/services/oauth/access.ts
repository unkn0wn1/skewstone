import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { installOf } from '../install-db'
import { sha256 } from '../auth'
import { tokenByHash, tokenById, type AgentTokenRow } from '../agent/token-store'
import { appConnectionsOpen } from '../../repos/agent-settings'
import { secretEqual } from './pkce'
import { ACCESS_PREFIX } from './secrets'
import { credentialByHash } from './store'
import { resourceMatch } from './resource'

const INVALID = 'That token is not valid. It may be wrong, expired or revoked.'

export interface PresentedToken {
  token: AgentTokenRow
  via?: 'oauth'
}

/** The bearer row for an sbt_ or sbo_ secret. OAuth also checks the access credential's resource and expiry. */
export function resolveBearer(ctx: ServiceCtx, secret: string | null, resource: string | null): PresentedToken {
  if (secret?.startsWith(ACCESS_PREFIX)) return oauthAccess(ctx, secret, resource)
  if (!secret || !secret.startsWith('sbt_') || secret.length > 200) throw new AppError('unauthenticated', INVALID)
  const hash = sha256(secret)
  const token = tokenByHash(installOf(ctx), hash)
  if (!token || !secretEqual(token.secretHash, hash)) throw new AppError('unauthenticated', INVALID)
  return { token }
}

function oauthAccess(ctx: ServiceCtx, secret: string, resource: string | null): PresentedToken {
  const hash = sha256(secret)
  const cred = credentialByHash(installOf(ctx), hash)
  if (!cred || cred.kind !== 'access' || !cred.tokenId || !secretEqual(cred.secretHash, hash)) throw new AppError('unauthenticated', INVALID)
  if (cred.expiresAt <= ctx.now().toISOString()) throw new AppError('unauthenticated', INVALID)
  const match = resource ? resourceMatch(installOf(ctx), resource) : null
  if (!match || match.resource !== cred.resource) throw new AppError('forbidden', 'This token was issued for a different address.')
  const token = tokenById(installOf(ctx), cred.tokenId)
  if (!token || !secretEqual(token.secretHash, `oauth:${token.id}`)) throw new AppError('unauthenticated', INVALID)
  return { token, via: 'oauth' }
}

/** Bearer tokens ignore this. An app connection stops while the site's switch is off. */
export function refuseAppConnections(ctx: ServiceCtx, token: AgentTokenRow): void {
  if (token.kind !== 'oauth') return
  if (!appConnectionsOpen(ctx.db, ctx.siteId)) throw new AppError('agent_paused', 'App connections are switched off for this site.')
}
