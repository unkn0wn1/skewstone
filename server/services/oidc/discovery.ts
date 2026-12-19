// Fetch an OpenID Connect discovery document through net-guard. No permission checks.
import { AppError } from '../errors'
import { BlockedDestination, checkPublicUrl, followSafely, readCapped } from '../net-guard'
import { assertOidcUrl, oidcAllowPrivate, oidcHttp, setOidcHttpDeps } from './http'

export { oidcAllowPrivate }

export const GOOGLE_ISSUER = 'https://accounts.google.com'
const CACHE_MS = 5 * 60_000
const MAX_BYTES = 64 * 1024
const ENTRA_HOSTS = new Set(['login.microsoftonline.com', 'login.microsoftonline.us', 'login.partner.microsoftonline.cn', 'login.chinacloudapi.cn'])
const ENTRA_MULTI = new Set(['common', 'organizations', 'consumers'])
const ENTRA_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface DiscoveryDoc {
  issuer: string
  authorizationEndpoint: string
  tokenEndpoint: string
  jwksUri: string
  tokenEndpointAuthMethods: string[]
}

export interface DiscoveryResult {
  issuer: string
  authorizationEndpoint: string
  authorizationHost: string
  tokenEndpoint: string
  jwksUri: string
  tokenEndpointAuthMethods: string[]
  entraTenant: string | null
  requireHd: boolean
}

type FetchLike = typeof fetch

const cache = new Map<string, { at: number; doc: DiscoveryDoc }>()

export function setOidcDiscoveryDeps(deps: { fetch?: FetchLike; resolve?: import('../net-guard').Resolver } | undefined): void {
  setOidcHttpDeps(deps)
  cache.clear()
}

export function normaliseIssuer(raw: string): string {
  return raw.trim().replace(/\/$/, '')
}

function entraSegment(issuer: string): string | null {
  let url: URL
  try {
    url = new URL(issuer)
  } catch {
    return null
  }
  if (!ENTRA_HOSTS.has(url.hostname.toLowerCase())) return null
  return url.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? null
}

export function entraTenantOf(issuer: string): string | null {
  const segment = entraSegment(issuer)
  if (!segment || ENTRA_MULTI.has(segment)) return null
  return segment
}

export function isGoogleIssuer(issuer: string): boolean {
  try {
    return new URL(issuer).hostname.toLowerCase() === 'accounts.google.com'
  } catch {
    return false
  }
}

export function refuseMultiTenantIssuer(issuer: string): void {
  const segment = entraSegment(issuer)
  if (segment && ENTRA_MULTI.has(segment)) {
    throw new AppError('validation_failed', 'This Microsoft issuer accepts tokens from any tenant, so another tenant could sign in as your people. Use an issuer that names one tenant, such as https://login.microsoftonline.com/<tenant>/v2.0.')
  }
}

function discoveryUrl(issuer: string): string {
  return `${normaliseIssuer(issuer)}/.well-known/openid-configuration`
}

function entraHost(issuer: string): string | null {
  try {
    const host = new URL(issuer).hostname.toLowerCase()
    return ENTRA_HOSTS.has(host) ? host : null
  } catch {
    return null
  }
}

/**
 * Entra returns a GUID issuer when the operator typed a domain-named tenant.
 * The GUID comes from Microsoft's discovery document for that tenant, so it is the issuer ID tokens will carry.
 */
function entraDomainMapsToGuid(configured: string, discovered: string): boolean {
  const configuredTenant = entraTenantOf(configured)
  const discoveredTenant = entraTenantOf(discovered)
  if (!configuredTenant || !discoveredTenant) return false
  if (ENTRA_GUID.test(configuredTenant) || !ENTRA_GUID.test(discoveredTenant)) return false
  return entraHost(configured) === entraHost(discovered)
}

function issuerMismatchMessage(configured: string, discovered: string): string {
  if (entraTenantOf(configured) && !ENTRA_GUID.test(entraTenantOf(configured) ?? '') && entraHost(configured)) {
    return `Microsoft returned the tenant ID issuer ${discovered}. Save the provider with that tenant ID in the issuer URL, for example https://login.microsoftonline.com/<tenant-id>/v2.0.`
  }
  return 'The discovery document names a different issuer than the one you entered.'
}

function asDoc(body: unknown, configured: string): DiscoveryDoc {
  if (!body || typeof body !== 'object') throw new AppError('validation_failed', 'The issuer did not return an OpenID Connect discovery document.')
  const row = body as Record<string, unknown>
  const issuer = typeof row.issuer === 'string' ? row.issuer : ''
  const authorizationEndpoint = typeof row.authorization_endpoint === 'string' ? row.authorization_endpoint : ''
  const tokenEndpoint = typeof row.token_endpoint === 'string' ? row.token_endpoint : ''
  const jwksUri = typeof row.jwks_uri === 'string' ? row.jwks_uri : ''
  if (!issuer || !authorizationEndpoint || !tokenEndpoint || !jwksUri) {
    throw new AppError('validation_failed', 'The discovery document is missing the issuer, authorization endpoint, token endpoint or JWKS address.')
  }
  const same = normaliseIssuer(issuer) === normaliseIssuer(configured) || issuer === configured
  if (!same && !entraDomainMapsToGuid(configured, issuer)) {
    throw new AppError('validation_failed', issuerMismatchMessage(configured, issuer))
  }
  refuseMultiTenantIssuer(issuer)
  const methods = Array.isArray(row.token_endpoint_auth_methods_supported)
    ? row.token_endpoint_auth_methods_supported.filter((item): item is string => typeof item === 'string')
    : []
  return { issuer, authorizationEndpoint, tokenEndpoint, jwksUri, tokenEndpointAuthMethods: methods }
}

async function fetchDoc(issuer: string): Promise<DiscoveryDoc> {
  const allowPrivate = oidcAllowPrivate()
  const { fetch: fetchImpl, resolve } = oidcHttp()
  const start = checkPublicUrl(discoveryUrl(issuer), { allowHttp: allowPrivate, field: 'issuer', example: 'https://login.example.org/realms/staff' })
  let fetched: Awaited<ReturnType<typeof followSafely>>
  try {
    fetched = await followSafely(start, { fetch: fetchImpl, resolve, allowPrivate, timeoutMs: 10_000, headers: { accept: 'application/json' } })
  } catch (error) {
    if (error instanceof BlockedDestination) throw new AppError('validation_failed', error.message)
    if (error instanceof AppError) throw error
    throw new AppError('validation_failed', 'Could not read the OpenID Connect discovery document from that issuer.')
  }
  if (fetched.res.status >= 400) throw new AppError('validation_failed', 'The issuer did not return an OpenID Connect discovery document.')
  const raw = await readCapped(fetched.res, MAX_BYTES)
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.toString('utf8')) as unknown
  } catch {
    throw new AppError('validation_failed', 'The issuer did not return an OpenID Connect discovery document.')
  }
  const doc = asDoc(parsed, issuer)
  await assertOidcUrl(doc.authorizationEndpoint, 'authorization_endpoint')
  await assertOidcUrl(doc.tokenEndpoint, 'token_endpoint')
  await assertOidcUrl(doc.jwksUri, 'jwks_uri')
  return doc
}

export async function discoverIssuer(issuer: string): Promise<DiscoveryResult> {
  const configured = issuer.trim()
  if (!configured) throw new AppError('validation_failed', 'Enter the issuer URL.', [{ path: 'issuer', message: 'Required.' }])
  refuseMultiTenantIssuer(configured)
  const key = normaliseIssuer(configured)
  const hit = cache.get(key)
  const doc = hit && Date.now() - hit.at < CACHE_MS ? hit.doc : await fetchDoc(configured)
  if (!hit || Date.now() - hit.at >= CACHE_MS) cache.set(key, { at: Date.now(), doc })
  let authorizationHost = ''
  try {
    authorizationHost = new URL(doc.authorizationEndpoint).host
  } catch {
    throw new AppError('validation_failed', 'The discovery document has an authorization endpoint that is not a web address.')
  }
  return {
    issuer: doc.issuer,
    authorizationEndpoint: doc.authorizationEndpoint,
    authorizationHost,
    tokenEndpoint: doc.tokenEndpoint,
    jwksUri: doc.jwksUri,
    tokenEndpointAuthMethods: doc.tokenEndpointAuthMethods,
    entraTenant: entraTenantOf(doc.issuer) ?? entraTenantOf(configured),
    requireHd: isGoogleIssuer(doc.issuer) || isGoogleIssuer(configured),
  }
}
