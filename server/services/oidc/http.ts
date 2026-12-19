// Guarded HTTP for OpenID Connect discovery, token and JWKS. Same rules as net-guard.
import { demoMode } from '../demo-mode'
import { AppError } from '../errors'
import { BlockedDestination, assertPublicDestination, checkPublicUrl, defaultResolver, type Resolver } from '../net-guard'

type FetchLike = typeof fetch

let fetchImpl: FetchLike = fetch
let resolveImpl: Resolver = defaultResolver

export function oidcAllowPrivate(): boolean {
  if (demoMode()) return false
  return process.env.SITEBUILDER_OIDC_ALLOW_PRIVATE === '1'
}

export function setOidcHttpDeps(deps: { fetch?: FetchLike; resolve?: Resolver } | undefined): void {
  fetchImpl = deps?.fetch ?? fetch
  resolveImpl = deps?.resolve ?? defaultResolver
}

export function oidcHttp(): { fetch: FetchLike; resolve: Resolver } {
  return { fetch: fetchImpl, resolve: resolveImpl }
}

/** Refuse a discovery, token or JWKS address that is not public https (or the development switch). */
export async function assertOidcUrl(raw: string, field: string): Promise<string> {
  const allowPrivate = oidcAllowPrivate()
  try {
    const checked = checkPublicUrl(raw, { allowHttp: allowPrivate, field, example: 'https://login.example.org/realms/staff' })
    await assertPublicDestination(checked, resolveImpl, allowPrivate)
    return checked
  } catch (error) {
    if (error instanceof BlockedDestination) throw new AppError('validation_failed', error.message)
    throw error
  }
}

function headerMap(headers: HeadersInit | Record<string, string> | undefined): Record<string, string> {
  if (!headers) return {}
  if (headers instanceof Headers) return Object.fromEntries(headers.entries())
  if (Array.isArray(headers)) return Object.fromEntries(headers)
  return { ...headers }
}

/**
 * Fetch that openid-client can use. Checks every hop. GET may follow a few redirects.
 * A token POST is not redirected: the body holds the client secret.
 */
export async function oidcGuardedFetch(url: string, options: { method: string; headers: Record<string, string>; body?: unknown; redirect: 'manual'; signal?: AbortSignal; duplex?: 'half' }): Promise<Response> {
  const method = (options.method || 'GET').toUpperCase()
  let current = url
  for (let hop = 0; hop <= 3; hop++) {
    const checked = await assertOidcUrl(current, 'url')
    const res = await fetchImpl(checked, {
      method,
      redirect: 'manual',
      headers: headerMap(options.headers),
      body: method === 'GET' || method === 'HEAD' ? undefined : options.body as BodyInit | null | undefined,
      signal: options.signal ?? AbortSignal.timeout(10_000),
      duplex: options.duplex,
    } as RequestInit)
    if (res.status >= 300 && res.status < 400) {
      if (method !== 'GET' && method !== 'HEAD') throw new AppError('validation_failed', 'The issuer redirected a token request, so nothing was sent on.')
      const loc = res.headers.get('location')
      if (!loc) throw new AppError('validation_failed', 'The issuer answered with a redirect but no new address.')
      current = new URL(loc, checked).toString()
      continue
    }
    return res
  }
  throw new AppError('validation_failed', 'Too many redirects from the issuer.')
}
