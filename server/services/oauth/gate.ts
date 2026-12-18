import type { H3Event } from 'h3'
import { agentGatewayEnabled } from '../../utils/agent'
import { issuerOrigin } from './issuer'

/** OAuth is advertised only when the gateway is on for this request and the issuer is usable. */
export function oauthOn(event?: H3Event): boolean {
  return !!issuerOrigin() && agentGatewayEnabled(event)
}
