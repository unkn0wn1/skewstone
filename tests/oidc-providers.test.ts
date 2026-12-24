// Company sign-in providers: rights, write-only secrets, discovery, Entra multi-tenant, private issuers, Google hd.
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { decryptSecret, secretKeyFromEnv } from '../server/services/auth'
import type { ActingAs } from '../server/services/context'
import { setOidcDiscoveryDeps } from '../server/services/oidc/discovery'
import { testOidcDiscovery } from '../server/services/oidc/providers'
import { callOperation, code } from './agent-helpers'
import { setup } from './helpers'

const KEY = randomBytes(32).toString('base64')
const ISSUER = 'https://idp.example.org'
const saved: Record<string, string | undefined> = {}

function env(name: string, value: string | undefined) {
  if (!(name in saved)) saved[name] = process.env[name]
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

function restoreEnv() {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
}

function discoveryDoc(issuer: string) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
  }
}

function fakeIssuer(issuer: string) {
  setOidcDiscoveryDeps({
    resolve: async () => ['1.2.3.4'],
    fetch: async (url) => {
      const href = String(url)
      if (href === `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`) {
        return new Response(JSON.stringify(discoveryDoc(issuer)), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('missing', { status: 404 })
    },
  })
}

function operatorOf(s: ReturnType<typeof setup>): ActingAs {
  s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
  return { id: s.admin.id, role: 'admin', isOperator: true }
}

const CREATE = {
  display_name: 'Company',
  issuer: ISSUER,
  client_id: 'skewstone',
  client_secret: 'super-secret-value',
  allowed_domains: ['example.org'],
  reason: 'The owner asked to add company sign-in.',
}

describe('oidc providers', () => {
  beforeEach(() => {
    env('SITEBUILDER_SECRET_KEY', KEY)
    env('SITEBUILDER_ORIGIN', 'https://builder.example.org')
    env('SITEBUILDER_OIDC_ALLOW_PRIVATE', undefined)
    env('SITEBUILDER_DEMO_MODE', undefined)
    fakeIssuer(ISSUER)
  })
  afterEach(() => {
    setOidcDiscoveryDeps(undefined)
    restoreEnv()
  })

  it('lets an operator save a provider, and refuses a site admin and a pinned token', async () => {
    const s = setup()
    const operator = operatorOf(s)
    const created = await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', CREATE) as { id: string; clientSecretSet: boolean }
    expect(created.clientSecretSet).toBe(true)
    const listed = invoke(s.ctx, guiPrincipal(operator), 'list_oidc_providers', {}) as { providers: { id: string }[] }
    expect(listed.providers.map((row) => row.id)).toContain(created.id)
    expect(await code(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_oidc_providers', {}))).toBe('forbidden')
    expect(await code(() => invoke(s.ctx, guiPrincipal(s.admin), 'create_oidc_provider', CREATE))).toBe('forbidden')
    const made = createAgentToken(s.ctx, operator, { name: 'Pinned', access: 'draft', siteIds: [s.ctx.siteId] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    expect(await code(() => callOperation(s.ctx, agent, 'list_oidc_providers', {}))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, agent, 'create_oidc_provider', CREATE))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, agent, 'update_oidc_provider', { provider_id: created.id, enabled: false, reason: 'Trying to disable the provider.' }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, agent, 'delete_oidc_provider', { provider_id: created.id, reason: 'Trying to delete the provider.' }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, agent, 'get_oidc_provider', { provider_id: created.id }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, agent, 'test_oidc_provider', { issuer: ISSUER }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, agent, 'set_oidc_required_domains', { domains: ['example.org'], reason: 'Trying to require company sign-in.' }))).toBe('forbidden')
  })

  it('never returns the client secret, and stores it encrypted', async () => {
    const s = setup()
    const operator = operatorOf(s)
    const created = await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', CREATE) as { id: string }
    const listed = invoke(s.ctx, guiPrincipal(operator), 'list_oidc_providers', {})
    const got = invoke(s.ctx, guiPrincipal(operator), 'get_oidc_provider', { provider_id: created.id })
    expect(JSON.stringify(listed)).not.toContain('super-secret-value')
    expect(JSON.stringify(got)).not.toContain('super-secret-value')
    expect(JSON.stringify(got)).not.toMatch(/clientSecret[^S]/)
    const row = s.install.prepare('SELECT ciphertext FROM install_secrets WHERE name = ?').get(`oidc:${created.id}:client_secret`) as { ciphertext: string }
    expect(row.ciphertext).not.toContain('super-secret-value')
    expect(decryptSecret(secretKeyFromEnv(KEY), row.ciphertext)).toBe('super-secret-value')
    await invoke(s.ctx, guiPrincipal(operator), 'update_oidc_provider', { provider_id: created.id, display_name: 'Staff', reason: 'The owner asked to rename the provider.' })
    const kept = s.install.prepare('SELECT ciphertext FROM install_secrets WHERE name = ?').get(`oidc:${created.id}:client_secret`) as { ciphertext: string }
    expect(decryptSecret(secretKeyFromEnv(KEY), kept.ciphertext)).toBe('super-secret-value')
  })

  it('runs discovery against a fake issuer and reports the authorization host', async () => {
    const s = setup()
    const operator = operatorOf(s)
    const tested = await invoke(s.ctx, guiPrincipal(operator), 'test_oidc_provider', { issuer: ISSUER }) as { issuer: string; authorizationHost: string; requireHd: boolean }
    expect(tested.issuer).toBe(ISSUER)
    expect(tested.authorizationHost).toBe('idp.example.org')
    expect(tested.requireHd).toBe(false)
  })

  it('refuses a multi-tenant Entra issuer at save', async () => {
    const s = setup()
    const operator = operatorOf(s)
    await expect(invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer: 'https://login.microsoftonline.com/common/v2.0' })).rejects.toMatchObject({
      code: 'validation_failed',
      message: expect.stringContaining('any tenant'),
    })
    await expect(invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer: 'https://login.microsoftonline.com/organizations/v2.0' })).rejects.toMatchObject({ code: 'validation_failed' })
    await expect(invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer: 'https://login.microsoftonline.com/consumers/v2.0' })).rejects.toMatchObject({ code: 'validation_failed' })
  })

  it('records a single-tenant Entra issuer', async () => {
    const s = setup()
    const operator = operatorOf(s)
    const issuer = 'https://login.microsoftonline.com/contoso.example.org/v2.0'
    fakeIssuer(issuer)
    const created = await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer }) as { entraTenant: string | null; requireHd: boolean }
    expect(created.entraTenant).toBe('contoso.example.org')
    expect(created.requireHd).toBe(false)
  })

  it('refuses a private issuer unless the development switch is on', async () => {
    const s = setup()
    const operator = operatorOf(s)
    await expect(invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer: 'https://127.0.0.1/realms/staff' })).rejects.toMatchObject({
      code: 'validation_failed',
    })
    env('SITEBUILDER_OIDC_ALLOW_PRIVATE', '1')
    fakeIssuer('https://127.0.0.1/realms/staff')
    setOidcDiscoveryDeps({
      resolve: async () => ['127.0.0.1'],
      fetch: async () => new Response(JSON.stringify(discoveryDoc('https://127.0.0.1/realms/staff')), { status: 200, headers: { 'content-type': 'application/json' } }),
    })
    const created = await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer: 'https://127.0.0.1/realms/staff' }) as { issuer: string }
    expect(created.issuer).toBe('https://127.0.0.1/realms/staff')
  })

  it('refuses the private-issuer switch in demo mode', async () => {
    env('SITEBUILDER_DEMO_MODE', '1')
    env('SITEBUILDER_OIDC_ALLOW_PRIVATE', '1')
    const s = setup()
    const operator = operatorOf(s)
    expect(await code(() => invoke(s.ctx, guiPrincipal(operator), 'test_oidc_provider', { issuer: 'https://127.0.0.1/realms/staff' }))).toBe('forbidden')
    await expect(testOidcDiscovery(s.ctx, { issuer: 'https://127.0.0.1/realms/staff' })).rejects.toMatchObject({ code: 'validation_failed' })
  })

  it('marks the Google issuer as requiring hd', async () => {
    const s = setup()
    const operator = operatorOf(s)
    fakeIssuer('https://accounts.google.com')
    const created = await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer: 'https://accounts.google.com' }) as { requireHd: boolean }
    expect(created.requireHd).toBe(true)
    const tested = await invoke(s.ctx, guiPrincipal(operator), 'test_oidc_provider', { issuer: 'https://accounts.google.com' }) as { requireHd: boolean }
    expect(tested.requireHd).toBe(true)
  })

  it('stores the GUID issuer when Entra discovery rewrites a domain-named tenant', async () => {
    const s = setup()
    const operator = operatorOf(s)
    const typed = 'https://login.microsoftonline.com/contoso.example.org/v2.0'
    const guid = 'https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111/v2.0'
    setOidcDiscoveryDeps({
      resolve: async () => ['1.2.3.4'],
      fetch: async (url) => {
        const href = String(url)
        if (href.includes('/.well-known/openid-configuration')) {
          return new Response(JSON.stringify({
            issuer: guid,
            authorization_endpoint: `${guid}/authorize`,
            token_endpoint: `${guid}/token`,
            jwks_uri: `${guid}/jwks`,
          }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return new Response('missing', { status: 404 })
      },
    })
    const created = await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, issuer: typed }) as { issuer: string; entraTenant: string | null }
    expect(created.issuer).toBe(guid)
    expect(created.entraTenant).toBe('11111111-1111-1111-1111-111111111111')
  })

  it('refuses trust-email on a provider that is not single-tenant Entra', async () => {
    const s = setup()
    const operator = operatorOf(s)
    expect(await code(() => invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, trust_email: true }))).toBe('validation_failed')
  })

  it('refuses an empty allowed-domain list', async () => {
    const s = setup()
    const operator = operatorOf(s)
    expect(await code(() => invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', { ...CREATE, allowed_domains: [] }))).toBe('validation_failed')
  })
})
