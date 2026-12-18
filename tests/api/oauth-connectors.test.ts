import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { auth, extractWWWAuthenticateParams, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'

let server: TestServer

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
})

afterAll(async () => {
  await server?.stop()
})

function memoryProvider(redirect: string): OAuthClientProvider & { url?: URL; clientId: string; saved?: { access_token: string; refresh_token?: string } } {
  const box = {
    url: undefined as URL | undefined,
    clientId: '',
    saved: undefined as { access_token: string; token_type: string; refresh_token?: string } | undefined,
    verifier: '',
  }
  return {
    get url() { return box.url },
    get clientId() { return box.clientId },
    get saved() { return box.saved },
    get redirectUrl() { return redirect },
    get clientMetadata() {
      return { redirect_uris: [redirect] as [string, ...string[]], client_name: 'Claude', token_endpoint_auth_method: 'none' as const, grant_types: ['authorization_code', 'refresh_token'] as ['authorization_code', 'refresh_token'], response_types: ['code'] as ['code'] }
    },
    clientInformation() { return box.clientId ? { client_id: box.clientId } : undefined },
    saveClientInformation(info) { if ('client_id' in info && typeof info.client_id === 'string') box.clientId = info.client_id },
    tokens() { return box.saved },
    saveTokens(tokens) { box.saved = { access_token: tokens.access_token, token_type: tokens.token_type, refresh_token: tokens.refresh_token } },
    redirectToAuthorization(url) { box.url = url },
    saveCodeVerifier(verifier) { box.verifier = verifier },
    codeVerifier() { return box.verifier },
  }
}

async function loginCookie() {
  const res = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: PASSWORD }),
  })
  expect(res.status).toBe(200)
  const cookie = res.headers.getSetCookie().find((item) => item.startsWith('sb_session='))
  expect(cookie).toBeTruthy()
  return cookie!.split(';')[0]!
}

describe('OAuth connector against the built server', () => {
  it('discovers, consents, lists tools, and rejects a reused refresh token', async () => {
    const mcp = `${server.baseUrl}/agent/mcp`
    const anonymous = await fetch(mcp, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' })
    const challenge = extractWWWAuthenticateParams(anonymous)
    expect(challenge.resourceMetadataUrl?.href).toContain('/.well-known/oauth-protected-resource/agent/mcp')
    const metadata = await fetch(challenge.resourceMetadataUrl!)
    expect(metadata.status).toBe(200)

    const provider = memoryProvider('http://127.0.0.1:8765/callback')
    expect(await auth(provider, { serverUrl: mcp })).toBe('REDIRECT')
    expect(provider.url).toBeTruthy()
    const cookie = await loginCookie()
    const started = await fetch(provider.url!, { headers: { cookie }, redirect: 'manual' })
    expect(started.status).toBe(302)
    const next = new URL(started.headers.get('location')!, server.baseUrl)
    expect(next.pathname.startsWith('/oauth/consent/')).toBe(true)
    const id = next.pathname.split('/').pop()!
    const view = await fetch(`${server.baseUrl}/oauth/transactions/${id}`, { headers: { cookie } })
    expect(view.status).toBe(200)
    const described = await view.json() as { clientName: string; redirectHost: string }
    expect(described.clientName).toBe('Claude')
    expect(described.redirectHost).toBe('127.0.0.1')
    const allowed = await fetch(`${server.baseUrl}/oauth/transactions/${id}`, {
      method: 'POST',
      headers: { cookie, origin: server.baseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'allow', access: 'draft' }),
    })
    expect(allowed.status).toBe(200)
    const code = new URL((await allowed.json() as { redirect: string }).redirect).searchParams.get('code')
    expect(code?.startsWith('sbc_')).toBe(true)
    expect(await auth(provider, { serverUrl: mcp, authorizationCode: code! })).toBe('AUTHORIZED')
    expect(provider.saved?.access_token?.startsWith('sbo_')).toBe(true)

    const transport = new StreamableHTTPClientTransport(new URL(mcp), { authProvider: provider })
    const client = new McpClient({ name: 'oauth-test', version: '0' })
    await client.connect(transport)
    const tools = await client.listTools()
    expect(tools.tools.some((tool) => tool.name === 'get_site')).toBe(true)
    await client.close()

    const refresh = provider.saved!.refresh_token!
    const clientId = provider.clientId
    const tokenEndpoint = `${server.baseUrl}/oauth/token`
    const rotated = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, resource: mcp }),
    })
    expect(rotated.status).toBe(200)
    const replay = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, resource: mcp }),
    })
    expect(replay.status).toBe(400)
    expect(await replay.json()).toMatchObject({ error: 'invalid_grant' })
    expect(server.logs()).not.toContain(provider.saved!.access_token)
    expect(server.logs()).not.toContain(refresh)
  })
})
