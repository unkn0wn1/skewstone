// Who is calling the middle tier. Adapters authenticate transport and build a Principal;
// invoke() runs policy. Rights come only from actor (role / can()); via and ids are for
// audit and rate-limit / deny-rule bucketing — never for authorization decisions.
import { and, eq } from 'drizzle-orm'
import { agentTokens } from '../../db/schema'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError } from '../errors'
import type { SignedInAgent } from './tokens'

export type PrincipalVia = 'gui' | 'chat' | 'mcp' | 'rest'

/**
 * One caller identity for the operation registry.
 * - `actor` — the only input to can() / role checks (AI–user parity, ADR 0005).
 * - `via` — how the call arrived (audit).
 * - `tokenId` / `sessionId` — bucket rate limits, deny rules, and audit; not rights.
 */
export type Principal = {
  actor: ActingAs
  via: PrincipalVia
  sessionId?: string
  tokenId?: string
}

/** MCP / agent-REST adapter helper. */
export function agentPrincipal(agent: SignedInAgent, via: 'mcp' | 'rest'): Principal {
  return { actor: agent.actor, via, tokenId: agent.token.id }
}

/** Builder chat adapter helper. Rights still come only from actor. */
export function chatPrincipal(actor: ActingAs, sessionId: string): Principal {
  return { actor: { ...actor, aiSessionId: sessionId }, via: 'chat', sessionId }
}

/** Builder GUI adapter helper. Rights still come only from actor. */
export function guiPrincipal(actor: ActingAs): Principal {
  return { actor, via: 'gui' }
}

export function actorOf(principal: Principal): ActingAs {
  return principal.actor
}

/**
 * Resolve the agent token row for rate limits, deny rules, and Operation.run handlers.
 * Requires tokenId (MCP/REST today). Does not grant rights — actor already carries those.
 */
export function requireAgentToken(ctx: ServiceCtx, principal: Principal): SignedInAgent {
  if (!principal.tokenId) {
    throw new AppError('internal', 'invoke() requires tokenId for agent adapters.')
  }
  const token = ctx.db
    .select()
    .from(agentTokens)
    .where(and(eq(agentTokens.id, principal.tokenId), eq(agentTokens.siteId, ctx.siteId)))
    .get()
  if (!token || token.status === 'revoked') {
    throw new AppError('unauthenticated', 'That token is not valid. It may be wrong, expired or revoked.')
  }
  if (token.ownerUserId !== principal.actor.id) {
    throw new AppError('internal', 'Principal actor does not own tokenId.')
  }
  return { token, actor: principal.actor }
}
