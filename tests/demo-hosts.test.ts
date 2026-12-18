import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertDemoHostsConfigured, cookieDomainForHost } from '../server/services/demo-hosts'
import { stubDemoFixtureHosts } from './demo-host-env'

afterEach(() => {
  vi.unstubAllEnvs()
})

function clearHosts() {
  vi.stubEnv('SITEBUILDER_SITES_ROOT_DOMAIN', '')
  vi.stubEnv('SITEBUILDER_ORIGIN', '')
  vi.stubEnv('SITEBUILDER_DEMO_RIVERSIDE_HOST', '')
  vi.stubEnv('SITEBUILDER_DEMO_CORPORATE_HOST', '')
}

describe('demo hostnames', () => {
  it('names every missing variable and refuses a built-in hostname', () => {
    clearHosts()
    expect(() => assertDemoHostsConfigured()).toThrow(/SITEBUILDER_SITES_ROOT_DOMAIN/)
    expect(() => assertDemoHostsConfigured()).toThrow(/SITEBUILDER_ORIGIN/)
    expect(() => assertDemoHostsConfigured()).toThrow(/SITEBUILDER_DEMO_RIVERSIDE_HOST/)
    expect(() => assertDemoHostsConfigured()).toThrow(/SITEBUILDER_DEMO_CORPORATE_HOST/)
    expect(() => assertDemoHostsConfigured()).toThrow(/no built-in hostname/)
  })

  it('rejects a hostname that includes a scheme', () => {
    stubDemoFixtureHosts()
    vi.stubEnv('SITEBUILDER_DEMO_RIVERSIDE_HOST', 'https://riverside.example.org')
    expect(() => assertDemoHostsConfigured()).toThrow(/SITEBUILDER_DEMO_RIVERSIDE_HOST must be a hostname/)
  })

  it('rejects an origin that is not absolute http or https', () => {
    stubDemoFixtureHosts()
    vi.stubEnv('SITEBUILDER_ORIGIN', 'builder.example.org')
    expect(() => assertDemoHostsConfigured()).toThrow(/SITEBUILDER_ORIGIN must be an absolute http or https origin/)
  })

  it('sets the cookie domain from the configured root', () => {
    vi.stubEnv('SITEBUILDER_SITES_ROOT_DOMAIN', 'example.org')
    expect(cookieDomainForHost('builder.example.org')).toBe('.example.org')
    expect(cookieDomainForHost('example.org:443')).toBe('.example.org')
    expect(cookieDomainForHost('notexample.org')).toBeUndefined()
    expect(cookieDomainForHost('example.org.evil.com')).toBeUndefined()
    expect(cookieDomainForHost('127.0.0.1:3020')).toBeUndefined()
    expect(cookieDomainForHost(undefined)).toBeUndefined()
  })

  it('sets no cookie domain when the root is missing', () => {
    vi.stubEnv('SITEBUILDER_SITES_ROOT_DOMAIN', '')
    expect(cookieDomainForHost('builder.example.org')).toBeUndefined()
  })
})
