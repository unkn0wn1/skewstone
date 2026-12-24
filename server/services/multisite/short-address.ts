// Short addresses (/api/v1/…, /agent/mcp, /agent/v1/…) when the pool is on.
// One active site: that site. A session: the last site it opened, if the person can still open it, else the landing
// site. A token whose site_ids lists exactly one site: that site. A token for several sites, or for every site the
// person can open, is refused on the agent door and is never aimed at the owner's last builder site. No credential
// on several sites: 401 on the API, 410 on /agent/mcp. /agent/s/<slug>/mcp stays the address a connector should use.
// A bearer that is not a usable one-site token does not choose a site. The agent door then answers 401 itself.
import type { H3Event } from 'h3'
import { sha256 } from '../auth'
import { TOKEN_PREFIX } from '../agent/tokens'
import { tokenByHash } from '../agent/token-store'
import { AppError } from '../errors'
import { agentAliasRefusal, unprefixedAgentDoor, type AgentDoor } from './aliases'
import { installSessionDetail, type InstallSessionDetail } from './install-sessions'
import { aliasSlug } from './landing'
import { activeSites, pinSiteToEvent, type PoolSite } from '../site-pool'
import { useMultisite, type Multisite } from './state'

const API = /^\/api\/v1(\/|$)/
// These do not name a site. Login, the demo checks and the Google mail return stay on the process default site.
const SITE_FREE = /^\/api\/v1\/(?:auth\/(?:login|logout|invite|password|oidc)(?:\/|$)|demo\/|health(?:\/|$)|settings\/mail\/google\/callback(?:\/|$)|install\/mail\/google\/callback(?:\/|$))/

export interface ShortFacts {
  path: string
  bearer: string | null
  sessionToken: string | null
  host: string | null
}

export type ShortDecision =
  | { kind: 'none' }
  | { kind: 'use'; site: PoolSite }
  | { kind: 'refuse'; status: number; body: { error: { code: string; message: string } } }

export function notFoundSite(): { error: { code: string; message: string } } {
  return new AppError('not_found', 'That site was not found.').toBody()
}

/** Open the site a short address chose, pinning it to the request when given. Null when this process has no pool. */
export function openResolvedSite(site: PoolSite, event?: H3Event) {
  const ms = useMultisite()
  if (!ms) return null
  return event ? pinSiteToEvent(event, ms.pool, site) : ms.pool.get(site)
}

function exampleSlug(active: PoolSite[], preferred: string[] | null): string | null {
  if (preferred?.length) {
    for (const id of preferred) {
      const site = active.find((s) => s.id === id)
      if (site) return site.slug
    }
  }
  return active[0]?.slug ?? null
}

function siteForSession(ms: Multisite, detail: InstallSessionDetail, host: string | null, active: PoolSite[]): PoolSite | null {
  const slug = aliasSlug(ms.install, detail.identity.id, detail.identity.platformOperator, host, ms.rootDomain, detail.lastSiteId)
  if (!slug) return null
  return active.find((s) => s.slug === slug) ?? null
}

function agentRefusal(door: AgentDoor, slug: string | null): ShortDecision {
  const refusal = agentAliasRefusal(door, slug)
  return { kind: 'refuse', status: refusal.status, body: refusal.body }
}

/** A presented token never falls through to the session. An unusable one leaves the site unchosen. */
function tokenDecision(ms: Multisite, door: AgentDoor | null, secret: string, active: PoolSite[]): ShortDecision {
  if (!door || !secret.startsWith(TOKEN_PREFIX) || secret.length > 200) return { kind: 'none' }
  const token = tokenByHash(ms.install, sha256(secret))
  if (!token) return { kind: 'none' }
  const only = token.siteIds?.length === 1 ? token.siteIds[0] : null
  if (only) {
    const site = active.find((s) => s.id === only)
    if (site) return { kind: 'use', site }
  }
  return agentRefusal(door, exampleSlug(active, token.siteIds))
}

function sessionOrAnonymous(ms: Multisite, facts: ShortFacts, door: AgentDoor | null, active: PoolSite[]): ShortDecision {
  const detail = facts.sessionToken ? installSessionDetail(ms.install, facts.sessionToken) : null
  if (detail) {
    const site = siteForSession(ms, detail, facts.host, active)
    if (site) return { kind: 'use', site }
    // Signed in, but on no site they can open. Leave the default site so /auth/me can say so.
    return { kind: 'none' }
  }
  if (door) return agentRefusal(door, exampleSlug(active, null))
  return { kind: 'refuse', status: 401, body: new AppError('unauthenticated', 'Sign in to use this address, or name the site in it.').toBody() }
}

/**
 * Which site an un-prefixed /api/v1 or /agent address uses, or a refusal.
 * Builder pages and paths that do not name a site return none.
 */
export function resolveShortAddress(facts: ShortFacts, ms: Multisite | null = useMultisite()): ShortDecision {
  if (!ms) return { kind: 'none' }
  const path = facts.path.split('?')[0] ?? facts.path
  const door = unprefixedAgentDoor(path)
  const api = API.test(path)
  if (!door && !api) return { kind: 'none' }
  const active = activeSites(ms.install)
  if (active.length === 0) return { kind: 'none' }
  if (active.length === 1) return { kind: 'use', site: active[0]! }
  if (api && SITE_FREE.test(path)) return { kind: 'none' }
  if (facts.bearer) return tokenDecision(ms, door, facts.bearer, active)
  return sessionOrAnonymous(ms, facts, door, active)
}
