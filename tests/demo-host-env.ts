import { vi } from 'vitest'

/** Hostnames the demo tests pin. The product has no built-in domain. */
export const DEMO_FIXTURE_HOSTS = {
  SITEBUILDER_SITES_ROOT_DOMAIN: 'skewstone.com',
  SITEBUILDER_ORIGIN: 'https://demo-admin.skewstone.com',
  SITEBUILDER_DEMO_RIVERSIDE_HOST: 'riverside.skewstone.com',
  SITEBUILDER_DEMO_CORPORATE_HOST: 'demo.skewstone.com',
} as const

/** Passed to a test server. SITEBUILDER_ORIGIN stays the server's own base URL. */
export const DEMO_SERVER_HOSTS = {
  SITEBUILDER_SITES_ROOT_DOMAIN: DEMO_FIXTURE_HOSTS.SITEBUILDER_SITES_ROOT_DOMAIN,
  SITEBUILDER_DEMO_RIVERSIDE_HOST: DEMO_FIXTURE_HOSTS.SITEBUILDER_DEMO_RIVERSIDE_HOST,
  SITEBUILDER_DEMO_CORPORATE_HOST: DEMO_FIXTURE_HOSTS.SITEBUILDER_DEMO_CORPORATE_HOST,
} as const

export function stubDemoFixtureHosts(): void {
  for (const [key, value] of Object.entries(DEMO_FIXTURE_HOSTS)) vi.stubEnv(key, value)
}

/** Set the fixture hostnames for one golden build, then put the process environment back. */
export async function withDemoFixtureHosts<T>(fn: () => Promise<T>): Promise<T> {
  const saved = new Map<string, string | undefined>()
  for (const [key, value] of Object.entries(DEMO_FIXTURE_HOSTS)) {
    saved.set(key, process.env[key])
    process.env[key] = value
  }
  try {
    return await fn()
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}
