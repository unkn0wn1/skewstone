// HTTP plumbing for the agent gateway: is it on, and who is calling.
// The gateway never reads cookies and never accepts a browser session (ADR 0018).
import { getRequestHeader, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import { clientIp } from './client-ip'
import type { ServiceCtx } from '../services/context'
import { AppError } from '../services/errors'
import { authenticateAgent, type SignedInAgent } from '../services/agent/tokens'
import { agentGatewayFlag } from '../../shared/agent-gateway-flag'
import { issuerOrigin, mcpPath, wwwAuthenticate } from '../../shared/oauth'
import { hit } from './rate-limit'
import { demoAgentConfigured, isDemoAgentRequest } from '../services/demo-agent'

/**
 * Is the gateway on for this request? Normal installs: on unless SITEBUILDER_AGENT_GATEWAY=0. The public demo: only on the
 * private listener (ADR 0023); every public hostname gets 404. Without an event this says whether a door exists at all.
 */
export function agentGatewayEnabled(event?: H3Event): boolean {
  if (!agentGatewayFlag()) return false
  if (process.env.SITEBUILDER_DEMO_MODE !== '1') return true
  if (!event) return demoAgentConfigured()
  return isDemoAgentRequest(getRequestHeader(event, 'host'))
}

export function bearerToken(event: H3Event): string | null {
  const h = getRequestHeader(event, 'authorization')
  const m = /^Bearer\s+(\S+)\s*$/i.exec(h ?? '')
  return m ? m[1]! : null
}

export function agentHeaders(event: H3Event) {
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
}

export function gatewayOff(event: H3Event) {
  agentHeaders(event)
  setResponseStatus(event, 404)
  return { error: { code: 'not_found', message: 'The agent gateway is not switched on for this site.' } }
}

/** Reject a browser page calling this API from an origin that is not on SITEBUILDER_AGENT_ALLOWED_ORIGINS (if that is set). */
export function checkOrigin(event: H3Event) {
  const allowed = (process.env.SITEBUILDER_AGENT_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const origin = getRequestHeader(event, 'origin')
  if (allowed.length && origin && !allowed.includes(origin)) throw new AppError('forbidden', 'This origin may not call the agent gateway.')
}

function presentedResource(event: H3Event): string | null {
  const origin = issuerOrigin()
  if (!origin) return null
  const slug = (event.context.siteRoute as { slug?: string } | undefined)?.slug
  if (slug && mcpPath(event.path)) return `${origin}/agent/s/${slug}/mcp`
  const path = mcpPath(event.path)
  return path ? `${origin}${path}` : null
}

/** Resolve the bearer token. Failed attempts are rate limited per address so a token cannot be guessed. */
export function signIn(event: H3Event, ctx: ServiceCtx): SignedInAgent {
  const ip = clientIp(event)
  const resource = presentedResource(event)
  if (resource) ctx.agentResource = resource
  try {
    return authenticateAgent(ctx, bearerToken(event), ip)
  } catch (error) {
    if (error instanceof AppError && error.code === 'unauthenticated') {
      const advertised = agentGatewayEnabled(event) && !!issuerOrigin()
      const challengePath = resource ? new URL(resource).pathname : event.path
      setResponseHeader(event, 'www-authenticate', advertised ? wwwAuthenticate(challengePath) : 'Bearer realm="sitebuilder-agent"')
      if (!hit(`agent-auth:${ip ?? 'unknown'}`, 20, 60_000)) throw new AppError('rate_limited', 'Too many failed attempts from this address. Wait a minute.', undefined, { retryAfterSeconds: 60 })
    }
    throw error
  }
}

export function errorStatus(event: H3Event, error: AppError) {
  setResponseStatus(event, error.status)
  const retry = (error.extra as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds
  if (retry) setResponseHeader(event, 'retry-after', retry)
}
