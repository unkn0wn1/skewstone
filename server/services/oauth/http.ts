import { defineEventHandler, getCookie, getQuery, getRequestHeader, getRouterParam, readBody, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import type Database from 'better-sqlite3'
import type { ServiceCtx } from '../context'
import { installOf } from '../install-db'
import { useMultisite } from '../multisite/state'
import { activeSites, pinSiteToEvent } from '../site-pool'
import { installSessionDetail } from '../multisite/install-sessions'
import { clientIp } from '../../utils/client-ip'
import { hit } from '../../utils/rate-limit'
import { useServiceCtx } from '../../utils/state'
import { oauthOn } from './gate'
import { issuerOrigin } from './issuer'
import { beginAuthorize, type AuthorizeQuery } from './authorize'
import { registerClient, type RegisterInput } from './clients'
import { allowConsent, denyConsent, describeConsent } from './consent'
import { exchangeCode, exchangeRefresh, revokePresented } from './grants'
import { authorizationServerMetadata, metadataOrigin, protectedResourceMetadata } from './metadata'
import { redactSecrets } from './secrets'
import type { OAuthOutcome } from './outcome'

const COOKIE = 'sb_session'

function installDb(event: H3Event): Database.Database {
  const ms = useMultisite()
  if (ms) return ms.install
  return installOf(useServiceCtx(event))
}

function openSite(event: H3Event, siteId: string): ServiceCtx | null {
  const ms = useMultisite()
  if (ms) {
    const site = activeSites(ms.install).find((item) => item.id === siteId)
    return site ? pinSiteToEvent(event, ms.pool, site).ctx() : null
  }
  const ctx = useServiceCtx(event)
  return ctx.siteId === siteId ? ctx : null
}

export function registerBudget(ip: string): boolean {
  return hit(`oauth-register:${ip || 'unknown'}`, 20, 60 * 60 * 1000) && hit('oauth-register:process', 100, 60 * 60 * 1000)
}

function limited(event: H3Event, key: string, limit: number, windowMs: number): boolean {
  return hit(`${key}:${clientIp(event) ?? 'unknown'}`, limit, windowMs)
}

function send(event: H3Event, outcome: OAuthOutcome) {
  if (outcome.type === 'redirect') {
    setResponseStatus(event, 302)
    setResponseHeader(event, 'location', outcome.location)
    setResponseHeader(event, 'cache-control', 'no-store')
    return ''
  }
  setResponseStatus(event, outcome.status)
  setResponseHeader(event, 'cache-control', 'no-store')
  return outcome.body
}

function cors(event: H3Event) {
  setResponseHeader(event, 'access-control-allow-origin', '*')
  setResponseHeader(event, 'access-control-allow-headers', 'content-type, authorization')
  setResponseHeader(event, 'access-control-allow-methods', 'GET, POST, OPTIONS')
}

function guard(event: H3Event) {
  if (!oauthOn(event)) {
    setResponseStatus(event, 404)
    return { error: 'not_found', error_description: 'OAuth is not switched on.' }
  }
  return null
}

async function form(event: H3Event): Promise<Record<string, string>> {
  const body = (await readBody(event).catch(() => undefined)) as Record<string, unknown> | undefined
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(body ?? {})) if (typeof value === 'string') out[key] = value
  return out
}

function person(event: H3Event, install: Database.Database) {
  const detail = installSessionDetail(install, getCookie(event, COOKIE))
  if (!detail || detail.identity.status !== 'active') return null
  return { id: detail.identity.id, name: detail.identity.name }
}

export function consentOriginOk(origin: string | undefined): boolean {
  return !!origin && origin === issuerOrigin()
}

function originOk(event: H3Event): boolean {
  return consentOriginOk(getRequestHeader(event, 'origin'))
}

export function metadataRoutes(event: H3Event) {
  if (!oauthOn(event)) return null
  const path = event.path.split('?')[0] ?? ''
  if (event.method === 'OPTIONS' && (path.startsWith('/.well-known/oauth-') || path.startsWith('/oauth/'))) {
    cors(event)
    setResponseStatus(event, 204)
    return ''
  }
  if (path === '/.well-known/oauth-authorization-server' && event.method === 'GET') {
    const origin = metadataOrigin()
    if (!origin) return null
    cors(event)
    setResponseHeader(event, 'cache-control', 'public, max-age=60')
    return authorizationServerMetadata(origin)
  }
  const prefix = '/.well-known/oauth-protected-resource'
  if (path.startsWith(prefix) && event.method === 'GET') {
    const doc = protectedResourceMetadata(installDb(event), path.slice(prefix.length) || '/')
    if (!doc) return null
    cors(event)
    setResponseHeader(event, 'cache-control', 'public, max-age=60')
    return doc
  }
  return null
}

export const authorizeRoute = defineEventHandler(async (event) => {
  const off = guard(event)
  if (off) return off
  if (!limited(event, 'oauth-authorize', 100, 15 * 60 * 1000)) return send(event, { type: 'json', status: 429, body: { error: 'temporarily_unavailable', error_description: 'Too many requests from this address.' } })
  const query = (event.method === 'POST' ? await form(event) : getQuery(event)) as AuthorizeQuery
  const outcome = await beginAuthorize(installDb(event), query, clientIp(event) ?? '', new Date(), (siteId) => openSite(event, siteId))
  if (outcome.type === 'redirect' && outcome.location.startsWith('/oauth/consent/') && !person(event, installDb(event))) {
    outcome.location = `/login?next=${encodeURIComponent(outcome.location)}`
  }
  return send(event, outcome)
})

export const registerRoute = defineEventHandler(async (event) => {
  cors(event)
  const off = guard(event)
  if (off) return off
  if (event.method === 'OPTIONS') return ''
  const ip = clientIp(event) ?? 'unknown'
  if (!registerBudget(ip)) {
    setResponseStatus(event, 429)
    return { error: 'temporarily_unavailable', error_description: 'Too many registration attempts.' }
  }
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as RegisterInput
  const result = registerClient(installDb(event), body, ip, new Date())
  setResponseStatus(event, result.status)
  return result.body
})

export const tokenRoute = defineEventHandler(async (event) => {
  cors(event)
  const off = guard(event)
  if (off) return off
  if (!limited(event, 'oauth-token', 50, 15 * 60 * 1000)) return send(event, { type: 'json', status: 429, body: { error: 'temporarily_unavailable', error_description: 'Too many requests from this address.' } })
  const body = await form(event)
  if (body.grant_type === 'authorization_code') return send(event, exchangeCode(installDb(event), body, new Date()))
  if (body.grant_type === 'refresh_token') return send(event, exchangeRefresh(installDb(event), body, new Date(), (siteId) => openSite(event, siteId)))
  return send(event, { type: 'json', status: 400, body: { error: 'unsupported_grant_type', error_description: 'Use authorization_code or refresh_token.' } })
})

export const revokeRoute = defineEventHandler(async (event) => {
  cors(event)
  const off = guard(event)
  if (off) return off
  if (!limited(event, 'oauth-revoke', 50, 15 * 60 * 1000)) return send(event, { type: 'json', status: 429, body: { error: 'temporarily_unavailable', error_description: 'Too many requests from this address.' } })
  const body = await form(event)
  if (body.token) revokePresented(installDb(event), body.token, new Date(), (siteId) => openSite(event, siteId))
  setResponseStatus(event, 200)
  setResponseHeader(event, 'cache-control', 'no-store')
  return {}
})

export const consentReadRoute = defineEventHandler((event) => {
  const off = guard(event)
  if (off) return off
  const install = installDb(event)
  const who = person(event, install)
  if (!who) {
    setResponseStatus(event, 401)
    return { error: 'unauthenticated', error_description: 'Sign in first.' }
  }
  const view = describeConsent(install, getRouterParam(event, 'id') ?? '', who, new Date())
  if (!view) {
    setResponseStatus(event, 404)
    return { error: 'not_found', error_description: 'This connection request has expired.' }
  }
  return view
})

export const consentWriteRoute = defineEventHandler(async (event) => {
  const off = guard(event)
  if (off) return off
  if (!originOk(event)) {
    setResponseStatus(event, 403)
    return { error: 'csrf', error_description: 'This request did not come from the builder.' }
  }
  const install = installDb(event)
  const who = person(event, install)
  if (!who) {
    setResponseStatus(event, 401)
    return { error: 'unauthenticated', error_description: 'Sign in first.' }
  }
  const id = getRouterParam(event, 'id') ?? ''
  const body = ((await readBody(event).catch(() => undefined)) ?? {}) as { decision?: string; access?: string }
  const view = describeConsent(install, id, who, new Date())
  const siteId = view?.sites.find((site) => site.marked)?.id
  const site = siteId ? openSite(event, siteId) : null
  if (!site) {
    setResponseStatus(event, 404)
    return { error: 'not_found', error_description: 'This connection request has expired.' }
  }
  const access = body.access === 'draft' ? 'draft' : 'read'
  const location = body.decision === 'deny' ? denyConsent(site, install, id, who.id, new Date()) : allowConsent(site, install, id, who, access, new Date())
  if (!location) {
    setResponseStatus(event, 400)
    return { error: 'access_denied', error_description: view?.refused ?? 'This connection request has expired.' }
  }
  return { redirect: location }
})

export function logSafe(error: unknown): string {
  return redactSecrets(error instanceof Error ? error.message : 'error')
}
