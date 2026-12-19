// Redirect matching follows the SDK's redirectUriMatches. Exact string, except a loopback port.
// URL keeps the brackets on an IPv6 hostname.
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

export function loopbackHost(hostname: string): boolean {
  return LOOPBACK.has(hostname.toLowerCase())
}

function parsed(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/** True when the requested URI is the registered one. Loopback may use any port. localhost is not 127.0.0.1. */
export function redirectUriMatches(requested: string, registered: string): boolean {
  if (requested === registered) return true
  const req = parsed(requested)
  const reg = parsed(registered)
  if (!req || !reg) return false
  if (!loopbackHost(req.hostname) || !loopbackHost(reg.hostname)) return false
  return req.protocol === reg.protocol && req.hostname === reg.hostname && req.pathname === reg.pathname && req.search === reg.search
}

/** A URI we are willing to store. https, or http on a loopback host. No userinfo, fragment, or wildcard. */
export function acceptableRedirect(value: string): boolean {
  const url = parsed(value)
  if (!url || url.username || url.password || url.hash) return false
  if (url.hostname.includes('*') || url.pathname.includes('*')) return false
  if (url.protocol === 'https:') return true
  return url.protocol === 'http:' && loopbackHost(url.hostname)
}

export function redirectHost(value: string): string {
  return new URL(value).hostname
}

export function matchingRedirect(requested: string, registered: readonly string[]): boolean {
  return registered.some((item) => redirectUriMatches(requested, item))
}
