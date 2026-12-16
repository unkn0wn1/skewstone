// Reads principal.actor only (ADR 0005). via, tokenId and sessionId are not rights.
import { ACTION_NAMES, can } from '../../../shared/roles'
import type { Capabilities } from '../../../shared/capabilities'
import type { Principal } from '../agent/principal'

export function capabilities(principal: Principal): Capabilities {
  return ACTION_NAMES.filter((action) => can(principal.actor, action))
}
