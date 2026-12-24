import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OAuthMetadataSchema, OAuthProtectedResourceMetadataSchema } from '@modelcontextprotocol/sdk/shared/auth.js'
import { extractWWWAuthenticateParams } from '@modelcontextprotocol/sdk/client/auth.js'
import { auditEvents } from '../server/db/schema'
import { audit } from '../server/services/audit'
import { findPerson } from '../server/services/sign-in'
import { confirmTotp, startTotp, twoFactorChallenge } from '../server/services/two-factor'
import { totpCode } from '../server/services/totp'
import { consentOriginOk, registerBudget } from '../server/services/oauth/http'
import { openDb } from '../server/db/client'
import { linkInstall } from '../server/services/install-db'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { sites } from '../server/db/schema'
import type { ServiceCtx } from '../server/services/context'
import { invoke, agentPrincipal, OPERATIONS } from '../server/services/agent/operations'
import { guiPrincipal } from '../server/services/agent/principal'
import { getSite } from '../server/services/agent/gateway'
import { authenticateAgent, updateAgentToken } from '../server/services/agent/tokens'
import { setToken, tokenById } from '../server/services/agent/token-store'
import { regenerateAgentToken } from '../server/services/agent/user-tokens'
import { setAgentsPaused } from '../server/services/agent/tokens'
import { createAgentToken } from '../server/services/agent/tokens'
import { listOpsFor } from '../server/services/agent/discovery'
import { AppError } from '../server/services/errors'
import { writeAppConnections } from '../server/repos/agent-settings'
import { writeAccess } from '../server/services/people-access'
import { issuerOrigin, wwwAuthenticate } from '../shared/oauth'
import { safeNext } from '../app/utils/safe-next'
import { insertClient } from '../server/services/oauth/store'
import { beginAuthorize } from '../server/services/oauth/authorize'
import type { OAuthOutcome } from '../server/services/oauth/outcome'
import { registerClient } from '../server/services/oauth/clients'
import { allowConsent, denyConsent, describeConsent } from '../server/services/oauth/consent'
import { fetchCimd, setCimdFetch, setCimdResolver } from '../server/services/oauth/cimd'
import { exchangeCode, exchangeRefresh } from '../server/services/oauth/grants'
import { authorizationServerMetadata, protectedResourceMetadata } from '../server/services/oauth/metadata'
import { s256Challenge } from '../server/services/oauth/pkce'
import { acceptableRedirect, redirectUriMatches } from '../server/services/oauth/redirect'
import { resourceMatch } from '../server/services/oauth/resource'
import { setup } from './helpers'

const ORIGIN = 'http://127.0.0.1:9'
const VERIFIER = 'a'.repeat(50)

function asJson(outcome: OAuthOutcome): { status: number; body: Record<string, unknown> } {
  if (outcome.type !== 'json') throw new Error('expected a JSON outcome')
  return { status: outcome.status, body: outcome.body as Record<string, unknown> }
}

function slugOf(s: ReturnType<typeof setup>) {
  return (s.install.prepare('SELECT slug FROM sites WHERE id = ?').get(s.ctx.siteId) as { slug: string }).slug
}

function resourceFor(s: ReturnType<typeof setup>) {
  return `${ORIGIN}/agent/s/${slugOf(s)}/mcp`
}

function saved() {
  return { origin: process.env.SITEBUILDER_ORIGIN, gateway: process.env.SITEBUILDER_AGENT_GATEWAY }
}

describe('OAuth connectors', () => {
  let env: { origin: string | undefined; gateway: string | undefined }

  beforeEach(() => {
    env = saved()
    process.env.SITEBUILDER_ORIGIN = ORIGIN
    process.env.SITEBUILDER_AGENT_GATEWAY = '1'
  })

  afterEach(() => {
    if (env.origin === undefined) delete process.env.SITEBUILDER_ORIGIN
    else process.env.SITEBUILDER_ORIGIN = env.origin
    if (env.gateway === undefined) delete process.env.SITEBUILDER_AGENT_GATEWAY
    else process.env.SITEBUILDER_AGENT_GATEWAY = env.gateway
    setCimdResolver(null)
    setCimdFetch(null)
  })

  function connect(s: ReturnType<typeof setup>, scope = 'read draft', redirect = 'https://claude.ai/api/mcp/auth_callback', exchange = true) {
    const registered = registerClient(s.install, { redirect_uris: [redirect], client_name: 'Claude', token_endpoint_auth_method: 'none' }, '203.0.113.10', s.clock.now())
    const clientId = String(registered.body.client_id)
    const resource = resourceFor(s)
    const started = beginAuthorize(s.install, {
      client_id: clientId,
      redirect_uri: redirect,
      response_type: 'code',
      code_challenge: s256Challenge(VERIFIER),
      code_challenge_method: 'S256',
      scope,
      state: 'xyz',
      resource,
    }, '203.0.113.10', s.clock.now(), () => s.ctx)
    return started.then((outcome) => {
      expect(outcome.type).toBe('redirect')
      if (outcome.type !== 'redirect') throw new Error('expected a consent redirect')
      const id = outcome.location.split('/').pop()!
      const codeUrl = allowConsent(s.ctx, s.install, id, { id: s.admin.id, name: 'spencer' }, 'draft', s.clock.now())
      expect(codeUrl).toBeTruthy()
      const code = new URL(codeUrl!).searchParams.get('code')!
      const tokens = exchange ? asJson(exchangeCode(s.install, { grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: clientId, redirect_uri: redirect, resource }, s.clock.now())) : { status: 0, body: {} as Record<string, unknown> }
      if (exchange) expect(tokens.status).toBe(200)
      return { clientId, resource, codeUrl: codeUrl!, code, tokens: tokens.body as { access_token: string; refresh_token: string }, id }
    })
  }

  it('serves metadata the SDK schemas accept, without OIDC scopes', () => {
    const s = setup()
    const as = authorizationServerMetadata(ORIGIN)
    expect(OAuthMetadataSchema.parse(as).code_challenge_methods_supported).toEqual(['S256'])
    expect(as.token_endpoint_auth_methods_supported).toEqual(['none'])
    expect(as.client_id_metadata_document_supported).toBe(true)
    expect(as.scopes_supported).toEqual(['read', 'draft'])
    expect(JSON.stringify(as)).not.toContain('offline_access')
    expect(JSON.stringify(as)).not.toContain('openid')
    const doc = protectedResourceMetadata(s.install, `/agent/s/${slugOf(s)}/mcp`)
    expect(OAuthProtectedResourceMetadataSchema.parse(doc).resource).toBe(resourceFor(s))
  })

  it('puts resource_metadata on the 401 challenge, and leaves it off when the origin is unset', () => {
    const header = wwwAuthenticate(`/agent/s/harbour/mcp`)
    const parsed = extractWWWAuthenticateParams(new Response(null, { headers: { 'WWW-Authenticate': header } }))
    expect(parsed.resourceMetadataUrl?.href).toBe(`${ORIGIN}/.well-known/oauth-protected-resource/agent/s/harbour/mcp`)
    expect(parsed.scope).toBe('read draft')
    delete process.env.SITEBUILDER_ORIGIN
    expect(wwwAuthenticate('/agent/mcp')).toBe('Bearer realm="sitebuilder-agent"')
    expect(issuerOrigin()).toBeNull()
  })

  it('refuses an unregistered redirect with 400 and does not redirect', async () => {
    const s = setup()
    const registered = registerClient(s.install, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude' }, '203.0.113.1', s.clock.now())
    const outcome = await beginAuthorize(s.install, {
      client_id: String(registered.body.client_id),
      redirect_uri: 'https://evil.example/steal',
      response_type: 'code',
      code_challenge: s256Challenge(VERIFIER),
      code_challenge_method: 'S256',
      resource: resourceFor(s),
    }, '203.0.113.1', s.clock.now(), () => s.ctx)
    expect(outcome.type).toBe('json')
    if (outcome.type === 'json') expect(outcome.status).toBe(400)
    expect(outcome.type).not.toBe('redirect')
    expect(safeNext('https://evil.example/steal')).toBeNull()
    expect(safeNext('/oauth/consent/abc')).toBe('/oauth/consent/abc')
  })

  it('matches a loopback port and not a different loopback host', () => {
    expect(redirectUriMatches('http://127.0.0.1:54321/callback', 'http://127.0.0.1/callback')).toBe(true)
    expect(redirectUriMatches('http://localhost:54321/callback', 'http://127.0.0.1/callback')).toBe(false)
    expect(acceptableRedirect('http://[::1]/callback')).toBe(true)
    expect(redirectUriMatches('http://[::1]:54321/callback', 'http://[::1]/callback')).toBe(true)
    expect(redirectUriMatches('https://claude.ai/api/mcp/auth_callback#x', 'https://claude.ai/api/mcp/auth_callback')).toBe(false)
    const s = setup()
    const bad = registerClient(s.install, { redirect_uris: ['cursor://callback'] }, '203.0.113.2', s.clock.now())
    expect(bad.status).toBe(400)
  })

  it('rejects a CIMD document whose client_id differs, and a private address, and issues no client secret', async () => {
    const s = setup()
    setCimdResolver(async () => ['1.1.1.1'])
    setCimdFetch(async () => new Response(JSON.stringify({ client_id: 'https://evil.example/client.json', client_name: 'ChatGPT', redirect_uris: ['https://chatgpt.com/callback'], token_endpoint_auth_method: 'none' }), { status: 200 }))
    expect(await fetchCimd(s.install, 'https://chatgpt.com/oauth/client.json', '203.0.113.3', s.clock.now())).toBeNull()
    let fetched = false
    setCimdResolver(async () => ['127.0.0.1'])
    setCimdFetch(async () => {
      fetched = true
      return new Response('{}', { status: 200 })
    })
    expect(await fetchCimd(s.install, 'https://chatgpt.com/oauth/client.json', '203.0.113.4', s.clock.now())).toBeNull()
    expect(fetched).toBe(false)
    const registered = registerClient(s.install, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], token_endpoint_auth_method: 'private_key_jwt' }, '203.0.113.5', s.clock.now())
    expect(registered.status).toBe(400)
    expect(JSON.stringify(registered.body)).not.toContain('client_secret')
  })

  it('shows the self-claimed name and the real redirect host, with no logo', async () => {
    const s = setup()
    const registered = registerClient(s.install, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'ChatGPT' }, '203.0.113.6', s.clock.now())
    const started = await beginAuthorize(s.install, {
      client_id: String(registered.body.client_id), redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code',
      code_challenge: s256Challenge(VERIFIER), code_challenge_method: 'S256', scope: 'read', resource: resourceFor(s),
    }, '203.0.113.6', s.clock.now(), () => s.ctx)
    if (started.type !== 'redirect') throw new Error('redirect')
    const view = describeConsent(s.install, started.location.split('/').pop()!, { id: s.admin.id, name: 'spencer' }, s.clock.now())
    expect(view?.clientName).toBe('ChatGPT')
    expect(view?.redirectHost).toBe('claude.ai')
    expect(view?.choices).toEqual(['read'])
    expect(JSON.stringify(view)).not.toContain('logo')
    expect(view?.sites.some((site) => site.marked)).toBe(true)
  })

  it('does not open a session when two-factor is on, so consent has no cookie yet', () => {
    process.env.SITEBUILDER_SECRET_KEY = Buffer.alloc(32, 4).toString('base64')
    const s = setup()
    const started = startTotp(s.ctx, s.admin.id)
    confirmTotp(s.ctx, s.admin.id, totpCode(started.secret, s.clock.now()))
    const person = findPerson(s.ctx, 'spencer@example.org', 'a-long-test-password')
    expect(twoFactorChallenge(s.ctx, person!.id)?.twoFactorRequired).toBe(true)
    const sessions = s.install.prepare('SELECT count(*) AS n FROM sessions').get() as { n: number }
    expect(sessions.n).toBe(0)
    delete process.env.SITEBUILDER_SECRET_KEY
  })

  it('refuses a consent POST whose Origin is not the builder', () => {
    expect(consentOriginOk('https://evil.example')).toBe(false)
    expect(consentOriginOk(undefined)).toBe(false)
    expect(consentOriginOk(ORIGIN)).toBe(true)
  })

  function secondSite(s: ReturnType<typeof setup>) {
    const { db } = openDb(':memory:', loadMigrationsFromDir())
    linkInstall(db, s.install)
    const id = 'site_canal000000000000000001'
    const now = s.clock.now().toISOString()
    db.insert(sites).values({ id, name: 'Canal', primaryDomain: null, settings: {}, createdAt: now }).run()
    s.install.prepare(`INSERT INTO sites (id, slug, name, status, storage_ref, created_at) VALUES (?, 'canal', 'Canal', 'active', 'v2', ?)`).run(id, now)
    s.install.prepare(`INSERT INTO memberships (identity_id, site_id, role, status, invited_by, created_at) VALUES (?, ?, 'publisher', 'active', NULL, ?)`).run(s.admin.id, id, now)
    const ctx: ServiceCtx = { db, siteId: id, registry: s.ctx.registry, now: s.clock.now, paths: s.ctx.paths }
    return { ctx, id }
  }

  it('refuses one site after a membership is removed and still allows the other', async () => {
    const s = setup()
    const flow = await connect(s)
    const other = secondSite(s)
    const open = (id: string) => (id === s.ctx.siteId ? s.ctx : id === other.id ? other.ctx : null)
    const moved = asJson(exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: `${ORIGIN}/agent/s/canal/mcp` }, s.clock.now(), open))
    expect(moved.status).toBe(200)
    const refresh = String(moved.body.refresh_token)
    const access = String(moved.body.access_token)
    other.ctx.agentResource = `${ORIGIN}/agent/s/canal/mcp`
    expect(authenticateAgent(other.ctx, access, null).token.id).toBeTruthy()
    s.ctx.agentResource = flow.resource
    expect(() => authenticateAgent(s.ctx, access, null)).toThrow(/different address/)
    s.install.prepare("UPDATE memberships SET status = 'removed' WHERE identity_id = ? AND site_id = ?").run(s.admin.id, other.id)
    const blocked = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: refresh, client_id: flow.clientId, resource: `${ORIGIN}/agent/s/canal/mcp` }, s.clock.now(), open)
    expect(asJson(blocked).body).toMatchObject({ error: 'invalid_grant' })
    const home = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: refresh, client_id: flow.clientId, resource: flow.resource }, s.clock.now(), open)
    expect(asJson(home).status).toBe(200)
  })

  it('rejects a deactivated person on every refresh', async () => {
    const s = setup()
    const flow = await connect(s)
    s.install.prepare("UPDATE identities SET status = 'deactivated' WHERE id = ?").run(s.admin.id)
    s.ctx.agentResource = flow.resource
    expect(() => authenticateAgent(s.ctx, String(flow.tokens.access_token), null)).toThrow(/not valid/)
    const dead = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(dead).body).toMatchObject({ error: 'invalid_grant' })
  })

  it('rejects a wrong verifier and will not try that code again', async () => {
    const s = setup()
    const flow = await connect(s, 'read draft', 'https://claude.ai/api/mcp/auth_callback', false)
    const code = flow.code
    const again = exchangeCode(s.install, { grant_type: 'authorization_code', code, code_verifier: 'b'.repeat(50), client_id: flow.clientId, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', resource: flow.resource }, s.clock.now())
    expect(asJson(again).body).toMatchObject({ error: 'invalid_grant' })
    const third = exchangeCode(s.install, { grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: flow.clientId, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', resource: flow.resource }, s.clock.now())
    expect(asJson(third).body).toMatchObject({ error: 'invalid_grant' })
  })

  it('stores only hashes, binds the access token to one resource, and keeps secrets out of the audit row', async () => {
    const s = setup()
    const flow = await connect(s)
    const access = String(flow.tokens.access_token)
    expect(access.startsWith('sbo_')).toBe(true)
    const hash = createHash('sha256').update(access).digest('hex')
    const stored = s.install.prepare('SELECT secret_hash FROM oauth_credentials WHERE secret_hash = ?').get(hash) as { secret_hash: string }
    expect(stored.secret_hash).toBe(hash)
    expect(JSON.stringify(s.install.prepare('SELECT secret_hash FROM oauth_credentials').all())).not.toContain(access)
    s.ctx.agentResource = flow.resource
    const agent = authenticateAgent(s.ctx, access, '203.0.113.10')
    expect(agent.actor.agent?.via).toBe('oauth')
    s.ctx.agentResource = `${ORIGIN}/agent/mcp`
    expect(() => authenticateAgent(s.ctx, access, '203.0.113.10')).toThrow(/different address/)
    audit(s.ctx, agent.actor, 'agent.note', { type: 'agent_token', id: agent.token.id }, { leaked: access })
    const row = s.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'agent.note')).all().at(-1)
    expect(JSON.stringify(row)).not.toContain('sbo_')
    expect(JSON.stringify(row)).toContain('[redacted]')
  })

  it('rotates a refresh token and revokes the connection when the old one is presented again', async () => {
    const s = setup()
    const flow = await connect(s)
    const first = String(flow.tokens.refresh_token)
    const rotated = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: first, client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(rotated).status).toBe(200)
    const second = String(asJson(rotated).body.refresh_token)
    expect(second).not.toBe(first)
    const replay = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: first, client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(replay).body).toMatchObject({ error: 'invalid_grant' })
    const third = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: second, client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(third).body).toMatchObject({ error: 'invalid_grant' })
    const reused = s.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'agent.oauth.refresh_reused')).all()
    expect(reused.length).toBe(1)
    expect(JSON.stringify(reused)).not.toContain('sbr_')
  })

  it('keeps a demoted person connected and uses the new role', async () => {
    const s = setup()
    const flow = await connect(s)
    writeAccess(s.ctx, s.admin.id, { role: 'publisher' })
    s.ctx.agentResource = flow.resource
    const agent = authenticateAgent(s.ctx, String(flow.tokens.access_token), null)
    expect(agent.token.status).toBe('active')
    expect(agent.actor.role).toBe('publisher')
  })

  it('refuses refresh after 30 days and update_token cannot extend it', async () => {
    const s = setup()
    const flow = await connect(s)
    const token = s.install.prepare("SELECT id FROM agent_tokens WHERE kind = 'oauth'").get() as { id: string }
    const later = new Date(s.clock.now().getTime() + 31 * 24 * 60 * 60 * 1000)
    const dead = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: flow.resource }, later, () => s.ctx)
    expect(asJson(dead).body).toMatchObject({ error: 'invalid_grant' })
    expect(() => updateAgentToken(s.ctx, s.admin, token.id, { expiresInDays: 90 })).toThrow(/30 days/)
    expect(() => updateAgentToken(s.ctx, s.admin, token.id, { siteIds: null })).toThrow(/follows the person/)
  })

  it('does not rotate or revoke when the site is paused or app connections are off', async () => {
    const s = setup()
    const flow = await connect(s)
    const refresh = String(flow.tokens.refresh_token)
    setAgentsPaused(s.ctx, s.admin, true)
    const paused = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: refresh, client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(paused).body).toMatchObject({ error: 'temporarily_unavailable' })
    setAgentsPaused(s.ctx, s.admin, false)
    writeAppConnections(s.ctx.db, s.ctx.siteId, false)
    const switched = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: refresh, client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(switched).body).toMatchObject({ error: 'temporarily_unavailable' })
    s.ctx.agentResource = flow.resource
    expect(() => authenticateAgent(s.ctx, String(flow.tokens.access_token), null)).toThrow(/switched off/)
    const bearer = createAgentToken(s.ctx, s.admin, { name: 'Script', access: 'read', rules: [] })
    expect(authenticateAgent(s.ctx, bearer.secret, null).token.kind).not.toBe('oauth')
    const row = tokenById(s.install, bearer.token.id)
    expect(row?.status).toBe('active')
  })

  const REASON = 'The owner asked to manage tokens.'

  function thrown(fn: () => unknown): AppError {
    try {
      fn()
    } catch (error) {
      if (error instanceof AppError) return error
      throw error
    }
    throw new Error('expected a refusal')
  }

  it('refuses create_token and rotate_token for an app connection, and a bearer token still can', async () => {
    const s = setup()
    const flow = await connect(s)
    s.ctx.agentResource = flow.resource
    const oauth = authenticateAgent(s.ctx, String(flow.tokens.access_token), null)
    const principal = agentPrincipal(oauth, 'mcp')
    const created = thrown(() => invoke(s.ctx, principal, 'create_token', { name: 'Left behind', reason: REASON }))
    expect(created).toMatchObject({ code: 'forbidden', message: 'An app connection cannot make or rotate tokens. Make one in Settings, Agents.' })
    const other = createAgentToken(s.ctx, s.admin, { name: 'Laptop', access: 'draft', rules: [] })
    const rotated = thrown(() => invoke(s.ctx, principal, 'rotate_token', { token_id: other.token.id, reason: REASON }))
    expect(rotated).toMatchObject({ code: 'forbidden', message: 'An app connection cannot make or rotate tokens. Make one in Settings, Agents.' })
    expect(tokenById(s.install, oauth.token.id)?.status).toBe('active')
    const names = listOpsFor(oauth, OPERATIONS).ops.map((o) => o.name)
    expect(names).not.toContain('create_token')
    expect(names).not.toContain('rotate_token')
    expect(names).toContain('update_token')
    const bearer = authenticateAgent(s.ctx, other.secret, null)
    const minted = invoke(s.ctx, agentPrincipal(bearer, 'mcp'), 'create_token', { name: 'From bearer', reason: REASON }) as { secret: string }
    expect(minted.secret).toMatch(/^sbt_/)
    const again = invoke(s.ctx, agentPrincipal(bearer, 'mcp'), 'rotate_token', { token_id: other.token.id, reason: REASON }) as { secret: string }
    expect(again.secret).toMatch(/^sbt_/)
  })

  it('counts an app connection mint refusal as a blocked attempt', async () => {
    const s = setup()
    const flow = await connect(s)
    s.ctx.agentResource = flow.resource
    const oauth = authenticateAgent(s.ctx, String(flow.tokens.access_token), null)
    const principal = agentPrincipal(oauth, 'mcp')
    for (let n = 0; n < 3; n++) expect(thrown(() => invoke(s.ctx, principal, 'create_token', { name: 'Nope', reason: REASON })).code).toBe('forbidden')
    expect(tokenById(s.install, oauth.token.id)?.status).toBe('paused')
  })

  it('lets an app connection pause another token and refuses widening, extending or resuming one', async () => {
    const s = setup()
    const flow = await connect(s)
    s.ctx.agentResource = flow.resource
    const oauth = authenticateAgent(s.ctx, String(flow.tokens.access_token), null)
    const principal = agentPrincipal(oauth, 'mcp')
    const other = createAgentToken(s.ctx, s.admin, { name: 'Laptop', access: 'read', rules: [], expiresInDays: 7 })
    expect(thrown(() => invoke(s.ctx, principal, 'update_token', { token_id: other.token.id, access: 'draft', reason: REASON })).code).toBe('forbidden')
    expect(thrown(() => invoke(s.ctx, principal, 'update_token', { token_id: other.token.id, expires_at: new Date(s.clock.now().getTime() + 60 * 24 * 60 * 60 * 1000).toISOString(), reason: REASON })).code).toBe('forbidden')
    invoke(s.ctx, principal, 'update_token', { token_id: other.token.id, status: 'paused', reason: REASON })
    expect(tokenById(s.install, other.token.id)).toMatchObject({ status: 'paused', access: 'read' })
    expect(thrown(() => invoke(s.ctx, principal, 'update_token', { token_id: other.token.id, status: 'active', reason: REASON })).code).toBe('forbidden')
    invoke(s.ctx, principal, 'revoke_token', { token_id: other.token.id, reason: REASON })
    expect(tokenById(s.install, other.token.id)?.status).toBe('revoked')
  })

  it('refuses rotate_token for an app connection and names the app on get_site', async () => {
    const s = setup()
    const flow = await connect(s)
    const token = s.install.prepare("SELECT id, secret_hash FROM agent_tokens WHERE kind = 'oauth'").get() as { id: string; secret_hash: string }
    expect(() => regenerateAgentToken(s.ctx, s.admin, token.id)).toThrow(/Disconnect it/)
    expect(tokenById(s.install, token.id)?.secretHash).toBe(token.secret_hash)
    s.ctx.agentResource = flow.resource
    const agent = authenticateAgent(s.ctx, String(flow.tokens.access_token), null)
    const site = getSite(s.ctx, agent)
    expect(site.you.connection).toBe('oauth')
    expect(site.you.app_name).toBe('Claude')
    expect(site.you.app_redirect_host).toBe('claude.ai')
  })

  it('rate limits the 21st registration from one address', () => {
    const s = setup()
    let last = 201
    for (let n = 0; n < 21; n++) {
      const ip = '198.51.100.21'
      if (!registerBudget(ip)) last = 429
      else last = registerClient(s.install, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: `App ${n}` }, ip, s.clock.now()).status
    }
    expect(last).toBe(429)
  })

  it('turns app connections off through the operation without deleting the row', async () => {
    const s = setup()
    const flow = await connect(s)
    const result = invoke(s.ctx, guiPrincipal(s.admin), 'set_app_connections', { enabled: false, reason: 'Review the connected apps.' })
    expect(result).toEqual({ enabled: false })
    const token = s.install.prepare("SELECT status FROM agent_tokens WHERE kind = 'oauth'").get() as { status: string }
    expect(token.status).toBe('active')
    const denied = await beginAuthorize(s.install, {
      client_id: flow.clientId, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code',
      code_challenge: s256Challenge(VERIFIER), code_challenge_method: 'S256', resource: flow.resource,
    }, '203.0.113.40', s.clock.now(), () => s.ctx)
    expect(denied.type).toBe('redirect')
    if (denied.type === 'redirect') expect(denied.location).toContain('access_denied')
  })

  it('cancels without issuing a code', async () => {
    const s = setup()
    const registered = registerClient(s.install, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude' }, '203.0.113.41', s.clock.now())
    const started = await beginAuthorize(s.install, {
      client_id: String(registered.body.client_id), redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code',
      code_challenge: s256Challenge(VERIFIER), code_challenge_method: 'S256', resource: resourceFor(s), state: 'xyz',
    }, '203.0.113.41', s.clock.now(), () => s.ctx)
    if (started.type !== 'redirect') throw new Error('redirect')
    const location = denyConsent(s.ctx, s.install, started.location.split('/').pop()!, s.admin.id, s.clock.now())
    expect(location).toContain('access_denied')
    expect(location).toContain('iss=')
    expect(location).not.toContain('code=')
  })

  it('revokes the connection when an exchanged code is presented again', async () => {
    const s = setup()
    const flow = await connect(s)
    expect(flow.codeUrl).toContain('iss=')
    const replay = exchangeCode(s.install, { grant_type: 'authorization_code', code: flow.code, code_verifier: VERIFIER, client_id: flow.clientId, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', resource: flow.resource }, s.clock.now())
    expect(asJson(replay).body).toMatchObject({ error: 'invalid_grant' })
    const row = s.install.prepare("SELECT status FROM agent_tokens WHERE kind = 'oauth'").get() as { status: string }
    expect(row.status).toBe('revoked')
  })

  it('deletes unused clients after a day and above 500 rows', () => {
    const s = setup()
    const old = new Date(s.clock.now().getTime() - 25 * 60 * 60 * 1000).toISOString()
    insertClient(s.install, { clientId: 'kept-because-connected', clientName: 'Kept', redirectUris: ['https://claude.ai/api/mcp/auth_callback'], createdAt: old, createdIp: '203.0.113.9' })
    s.install.prepare(`INSERT INTO agent_tokens (id, identity_id, name, secret_hash, prefix, access, status, created_by, created_site_id, created_at, kind, client_id) VALUES ('tok_kept', ?, 'Kept', 'oauth:tok_kept', 'oauth', 'read', 'active', ?, ?, ?, 'oauth', 'kept-because-connected')`).run(s.admin.id, s.admin.id, s.ctx.siteId, old)
    insertClient(s.install, { clientId: 'old-unused', clientName: 'Old', redirectUris: ['https://claude.ai/api/mcp/auth_callback'], createdAt: old, createdIp: '203.0.113.9' })
    for (let n = 0; n < 500; n++) insertClient(s.install, { clientId: `flood-${n}`, clientName: 'Flood', redirectUris: ['https://claude.ai/api/mcp/auth_callback'], createdAt: s.clock.now().toISOString(), createdIp: '203.0.113.9' })
    const added = registerClient(s.install, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'New' }, '203.0.113.9', s.clock.now())
    expect(added.status).toBe(201)
    const ids = s.install.prepare('SELECT client_id FROM oauth_clients').all() as { client_id: string }[]
    expect(ids.some((row) => row.client_id === 'old-unused')).toBe(false)
    expect(ids.some((row) => row.client_id === 'kept-because-connected')).toBe(true)
    expect(ids.length).toBeLessThanOrEqual(502)
  })

  it('rejects an expired refresh credential even when the parent token has not expired', async () => {
    const s = setup()
    const flow = await connect(s)
    const past = new Date(s.clock.now().getTime() - 1000).toISOString()
    s.install.prepare("UPDATE oauth_credentials SET expires_at = ? WHERE kind = 'refresh'").run(past)
    const expired = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(expired).status).toBe(400)
    expect(asJson(expired).body).toMatchObject({ error: 'invalid_grant' })
  })

  it('rejects a paused connection on refresh without rotating or revoking it', async () => {
    const s = setup()
    const flow = await connect(s)
    const token = s.install.prepare("SELECT id FROM agent_tokens WHERE kind = 'oauth'").get() as { id: string }
    setToken(s.install, token.id, { status: 'paused', pausedReason: 'admin' })
    const paused = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(paused).status).toBe(400)
    expect(asJson(paused).body).toMatchObject({ error: 'temporarily_unavailable' })
    expect(tokenById(s.install, token.id)?.status).toBe('paused')
    setToken(s.install, token.id, { status: 'active', pausedReason: null })
    const resumed = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: flow.resource }, s.clock.now(), () => s.ctx)
    expect(asJson(resumed).status).toBe(200)
  })

  it('enforces site scoping (usableOn) on refresh even when the owner has membership on the other site', async () => {
    const s = setup()
    const flow = await connect(s)
    const other = secondSite(s)
    const token = s.install.prepare("SELECT id FROM agent_tokens WHERE kind = 'oauth'").get() as { id: string }
    setToken(s.install, token.id, { siteIds: [s.ctx.siteId] })
    const open = (id: string) => (id === s.ctx.siteId ? s.ctx : id === other.id ? other.ctx : null)
    const wrongSite = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: `${ORIGIN}/agent/s/canal/mcp` }, s.clock.now(), open)
    expect(asJson(wrongSite).status).toBe(400)
    expect(asJson(wrongSite).body).toMatchObject({ error: 'invalid_grant' })
    const allowedSite = exchangeRefresh(s.install, { grant_type: 'refresh_token', refresh_token: String(flow.tokens.refresh_token), client_id: flow.clientId, resource: flow.resource }, s.clock.now(), open)
    expect(asJson(allowedSite).status).toBe(200)
  })

  it('does not treat a deleted site as a resource', () => {
    const s = setup()
    const slug = slugOf(s)
    s.install.prepare("UPDATE sites SET status = 'deleted' WHERE id = ?").run(s.ctx.siteId)
    expect(resourceMatch(s.install, `${ORIGIN}/agent/s/${slug}/mcp`)).toBeNull()
  })
})
