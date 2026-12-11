// Who is calling the middle tier. Adapters (MCP, agent REST, later GUI/chat) authenticate
// transport and build a Principal; invoke() is the only entry that runs business policy.
import type { ActingAs } from '../context'
import { AppError } from '../errors'
import type { SignedInAgent } from './tokens'

/**
 * A caller of the operation registry. PR1 wires `agent` only (MCP + agent REST).
 * `user` and `ai` are reserved for migrating the builder GUI and builder chat.
 */
export type Principal =
  | { kind: 'user'; actor: ActingAs }
  | { kind: 'agent'; agent: SignedInAgent }
  | { kind: 'ai'; actor: ActingAs; sessionId: string }

export function agentPrincipal(agent: SignedInAgent): Principal {
  return { kind: 'agent', agent }
}

/** The ActingAs every domain service already expects (owner + via markers). */
export function actorOf(principal: Principal): ActingAs {
  return principal.kind === 'agent' ? principal.agent.actor : principal.actor
}

/** PR1: only agent tokens go through invoke. Other kinds throw until later PRs wire them. */
export function requireAgent(principal: Principal): SignedInAgent {
  if (principal.kind !== 'agent') {
    throw new AppError('internal', `invoke() has no ${principal.kind} adapter yet; only agent principals are wired.`)
  }
  return principal.agent
}
