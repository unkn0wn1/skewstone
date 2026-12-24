// Put the request's site runtime on the event so routes take the site from the request, not from process-wide state.
// A prefixed address (/api/v1/s/<slug>, /agent/s/<slug>) was already chosen. An unknown slug is a 404 here.
// A short address is resolved in services/multisite/short-address.ts: the only site, this session's last site, or a
// token limited to one site. When that cannot choose, the agent door is 410 and the API is 401.
import { defineEventHandler, getCookie, getRequestHeader, getRequestHost, setResponseStatus, type H3Event } from 'h3'
import { demoMode } from '../services/demo-mode'
import { notFoundSite, openResolvedSite, resolveShortAddress, type ShortFacts } from '../services/multisite/short-address'
import { SESSION_COOKIE } from '../utils/api'
import { tryDefaultRuntime } from '../utils/state'

function hostOf(event: H3Event): string | null {
  try {
    return getRequestHost(event, { xForwardedHost: true }) || null
  } catch {
    return null
  }
}

function factsOf(event: H3Event): ShortFacts {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(getRequestHeader(event, 'authorization') ?? '')
  const path = (event.path || event.node.req.url || '/').split('?')[0] ?? '/'
  return { path, bearer: match?.[1] ?? null, sessionToken: getCookie(event, SESSION_COOKIE) ?? null, host: hostOf(event) }
}

export default defineEventHandler((event) => {
  if (event.context.siteMissing) {
    setResponseStatus(event, 404)
    return notFoundSite()
  }
  if (event.context.site) return
  const decision = resolveShortAddress(factsOf(event))
  if (decision.kind === 'refuse') {
    setResponseStatus(event, decision.status)
    return decision.body
  }
  if (decision.kind === 'use') {
    const runtime = openResolvedSite(decision.site, event)
    if (runtime) event.context.site = runtime
    return
  }
  // Demo mode: site #1 comes from the visitor's sandbox (useServiceCtx); other sites were picked from its install.
  if (demoMode()) return
  const runtime = tryDefaultRuntime()
  if (runtime) event.context.site = runtime
})
