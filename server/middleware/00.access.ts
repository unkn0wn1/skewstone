// Check the Cloudflare Access token on every request when Access is configured (ADR 0007).
// Health checks are exempt so the container's own health probe works.
import { defineEventHandler, getRequestHeader, setResponseHeader, setResponseStatus } from 'h3'
import { accessConfigFromEnv, createAccessVerifier } from '../services/access'
import { agentGatewayFlag } from '../../shared/agent-gateway-flag'

const config = accessConfigFromEnv(process.env)
const verify = config ? createAccessVerifier(config) : null
const EXEMPT = new Set(['/api/health', '/api/v1/health'])
// Cloudflare Access cannot sign in an AI connector. With SITEBUILDER_AGENT_ACCESS=bypass the /agent/ and OAuth paths skip
// the Access check here and rely on the bearer token or OAuth connection alone. Bypass has no effect unless the gateway
// is on (unset or 1). It does not skip Access on builder pages or /api/. Do the same in Cloudflare: a Bypass policy for
// /agent/*, /oauth/* and /.well-known/*. See ADR 0007 and docs/agent-gateway.md.
const agentBypass = () => process.env.SITEBUILDER_AGENT_ACCESS === 'bypass' && agentGatewayFlag()
const isAgentPath = (path: string) => path === '/agent' || path.startsWith('/agent/')
const isOAuthPath = (path: string) => path.startsWith('/.well-known/oauth-protected-resource') || path === '/.well-known/oauth-authorization-server' || path.startsWith('/oauth/')
// Preview links (G12) live on their own hostname with no Access in front. nginx marks those requests and only lets /s/
// through there; on the builder host it overwrites the mark and refuses /s/. The route itself checks the mark again.
const isPreviewRequest = (path: string, surface: string | undefined) => surface === 'preview' && path.startsWith('/s/')

export default defineEventHandler(async (event) => {
  if (process.env.SITEBUILDER_DEMO_MODE === '1') return
  const path = event.path.split('?')[0]!
  if (!verify || EXEMPT.has(path) || (agentBypass() && (isAgentPath(path) || isOAuthPath(path))) || isPreviewRequest(path, getRequestHeader(event, 'x-skewstone-surface'))) return
  const result = await verify(getRequestHeader(event, 'cf-access-jwt-assertion'))
  if (result.ok) {
    event.context.accessEmail = result.email
    return
  }
  console.warn(JSON.stringify({ level: 'warn', msg: 'access denied', reason: result.reason, path: event.path }))
  setResponseStatus(event, 403)
  if (event.path.startsWith('/api/')) return { error: { code: 'forbidden', message: 'Sign in through Cloudflare Access first.' } }
  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return 'Sign in through Cloudflare Access first.'
})
