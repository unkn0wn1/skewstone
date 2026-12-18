// Whether a settings save may add an https origin the page will call. The operation does not decide this.
import { can } from '../../../shared/roles'
import type { ActingAs } from '../context'

export type EndpointOriginDecision = 'allow' | 'needs_confirm' | 'refuse'

/**
 * A widening save needs the same person who may confirm a plugin's declared origins.
 * When the site setting is off, only an operator may store the address, and nothing is staged.
 */
export function decideEndpointOrigin(actor: ActingAs, widens: boolean, confirmsOrigins: boolean, confirmOrigins: boolean): EndpointOriginDecision {
  if (!widens) return 'allow'
  if (can(actor, 'plugin.approve')) return 'allow'
  if (!confirmsOrigins) return 'refuse'
  return confirmOrigins ? 'allow' : 'needs_confirm'
}
