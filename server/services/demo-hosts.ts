// Demo hostnames come from the environment. There is no built-in domain. A missing value
// fails demo start and fails the golden snapshot build.

const ROOT = 'SITEBUILDER_SITES_ROOT_DOMAIN'
const ORIGIN = 'SITEBUILDER_ORIGIN'
const RIVERSIDE = 'SITEBUILDER_DEMO_RIVERSIDE_HOST'
const CORPORATE = 'SITEBUILDER_DEMO_CORPORATE_HOST'

function present(name: string): string | undefined {
  const value = process.env[name]?.trim()
  return value ? value : undefined
}

function hostname(name: string): string {
  const value = present(name)?.toLowerCase().replace(/\.$/, '')
  if (!value) throw new Error(`Demo hostnames come from the environment. Set ${name}. There is no built-in hostname.`)
  if (value.includes('://') || value.includes('/') || value.includes(':') || /\s/.test(value)) {
    throw new Error(`${name} must be a hostname, with no scheme, port or path.`)
  }
  return value
}

/** Parent domain for built-in demo addresses and the session cookie. */
export function demoRootDomain(): string {
  return hostname(ROOT)
}

/** Public hostname of the Riverside demo site. */
export function demoRiversideHost(): string {
  return hostname(RIVERSIDE)
}

/** Public hostname of the corporate demo site (a custom domain; the slug is separate). */
export function demoCorporateHost(): string {
  return hostname(CORPORATE)
}

/** Builder origin written into the golden snapshot. */
export function demoAdminOrigin(): string {
  const value = present(ORIGIN)
  if (!value) throw new Error(`Demo hostnames come from the environment. Set ${ORIGIN}. There is no built-in hostname.`)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${ORIGIN} must be an absolute http or https origin.`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`${ORIGIN} must be an absolute http or https origin.`)
  return url.origin
}

/** Throws when demo mode, or a golden build, is missing a hostname or has a bad one. */
export function assertDemoHostsConfigured(): void {
  const missing = [ROOT, ORIGIN, RIVERSIDE, CORPORATE].filter((name) => !present(name))
  if (missing.length) {
    throw new Error(`Demo hostnames come from the environment. Set ${missing.join(', ')}. There is no built-in hostname.`)
  }
  demoRootDomain()
  demoAdminOrigin()
  demoRiversideHost()
  demoCorporateHost()
}

/** Root domain when it is set and is a hostname. Undefined when it is missing or not a hostname. */
export function optionalRootDomain(): string | undefined {
  const value = present(ROOT)?.toLowerCase().replace(/\.$/, '')
  if (!value || value.includes('://') || value.includes('/') || value.includes(':') || /\s/.test(value)) return undefined
  return value
}

/** Cookie Domain for a request host under the configured root, or undefined. */
export function cookieDomainForHost(hostHeader: string | undefined): string | undefined {
  const root = optionalRootDomain()
  if (!root) return undefined
  const host = (hostHeader ?? '').split(':')[0]?.trim().toLowerCase().replace(/\.$/, '') ?? ''
  if (!host) return undefined
  if (host === root || host.endsWith(`.${root}`)) return `.${root}`
  return undefined
}
