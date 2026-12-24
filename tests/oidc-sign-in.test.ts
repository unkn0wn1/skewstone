// Company sign-in: fake issuer, linking, token checks, mix-up, next, TOTP skip.
import { createHash, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey } from 'jose'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import type { ActingAs } from '../server/services/context'
import { setOidcDiscoveryDeps } from '../server/services/oidc/discovery'
import { startOidcSignIn } from '../server/services/oidc/start'
import { twoFactorChallenge, startTotp, confirmTotp } from '../server/services/two-factor'
import { totpCode } from '../server/services/totp'
import { code } from './agent-helpers'
import { setup } from './helpers'

const KEY = randomBytes(32).toString('base64')
const ISSUER = 'https://idp.example.org'
const ANON = guiPrincipal({ id: '', role: 'none', isOperator: false })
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

function operatorOf(s: ReturnType<typeof setup>): ActingAs {
  s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
  return { id: s.admin.id, role: 'admin', isOperator: true }
}

interface TokenPlan {
  nonce?: string
  aud?: string
  iss?: string
  exp?: number
  iat?: number
  sub?: string
  email?: string | null
  email_verified?: boolean | string | null
  tid?: string
  hd?: string
  preferred_username?: string
  badSig?: boolean
  omitEmail?: boolean
}

class FakeIssuer {
  challenges = new Map<string, string>()
  lastVerifier = ''
  plan: TokenPlan = {}
  otherKey: CryptoKey | null = null
  constructor(
    readonly issuer: string,
    readonly clientId: string,
    readonly privateKey: CryptoKey,
    readonly publicJwk: Record<string, unknown>,
  ) {}

  discovery() {
    return {
      issuer: this.issuer,
      authorization_endpoint: `${this.issuer}/authorize`,
      token_endpoint: `${this.issuer}/token`,
      jwks_uri: `${this.issuer}/jwks`,
      token_endpoint_auth_methods_supported: ['client_secret_post'],
    }
  }

  async idToken(nonce: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000)
    const plan = this.plan
    const claims: Record<string, unknown> = {
      sub: plan.sub ?? 'sub-ada',
      nonce: plan.nonce ?? nonce,
    }
    if (!plan.omitEmail) claims.email = plan.email === undefined ? 'pat@example.org' : plan.email
    if (plan.email_verified !== undefined && plan.email_verified !== null) claims.email_verified = plan.email_verified
    else if (plan.email_verified !== null) claims.email_verified = true
    if (plan.tid) claims.tid = plan.tid
    if (plan.hd) claims.hd = plan.hd
    if (plan.preferred_username) claims.preferred_username = plan.preferred_username
    const key = plan.badSig && this.otherKey ? this.otherKey : this.privateKey
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(plan.iss ?? this.issuer)
      .setAudience(plan.aud ?? this.clientId)
      .setIssuedAt(plan.iat ?? now)
      .setExpirationTime(plan.exp ?? now + 300)
      .sign(key)
  }
}

async function makeIssuer(issuer: string, clientId = 'skewstone'): Promise<FakeIssuer> {
  const pair = await generateKeyPair('RS256')
  const jwk = await exportJWK(pair.publicKey)
  const fake = new FakeIssuer(issuer, clientId, pair.privateKey, { ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' })
  const other = await generateKeyPair('RS256')
  fake.otherKey = other.privateKey
  return fake
}

function bodyOf(init?: RequestInit): URLSearchParams {
  const raw = init?.body
  if (!raw) return new URLSearchParams()
  if (typeof raw === 'string') return new URLSearchParams(raw)
  if (raw instanceof URLSearchParams) return raw
  return new URLSearchParams(String(raw))
}

function installFakes(issuers: FakeIssuer[]) {
  const byHost = new Map(issuers.map((item) => [new URL(item.issuer).origin + new URL(item.issuer).pathname.replace(/\/$/, ''), item]))
  const find = (href: string) => {
    for (const item of issuers) {
      if (href.startsWith(item.issuer)) return item
    }
    return issuers[0]
  }
  setOidcDiscoveryDeps({
    resolve: async () => ['1.2.3.4'],
    fetch: async (url, init) => {
      const href = String(url)
      const fake = find(href)
      if (!fake) return new Response('missing', { status: 404 })
      if (href === `${fake.issuer.replace(/\/$/, '')}/.well-known/openid-configuration` || href.includes('/.well-known/openid-configuration')) {
        const match = issuers.find((item) => href.startsWith(item.issuer.replace(/\/$/, ''))) ?? fake
        return new Response(JSON.stringify(match.discovery()), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (href.includes('/jwks')) {
        const match = issuers.find((item) => href.startsWith(item.issuer)) ?? fake
        return new Response(JSON.stringify({ keys: [match.publicJwk] }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if ((init?.method ?? 'GET').toUpperCase() === 'POST' && href.includes('/token')) {
        const match = issuers.find((item) => href.startsWith(item.issuer)) ?? fake
        const body = bodyOf(init)
        const verifier = body.get('code_verifier') ?? ''
        match.lastVerifier = verifier
        const code = body.get('code') ?? ''
        const challenge = match.challenges.get(code)
        const got = createHash('sha256').update(verifier).digest('base64url')
        if (!challenge || got !== challenge) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400, headers: { 'content-type': 'application/json' } })
        const nonce = code.startsWith('n:') ? code.slice(2) : ''
        const id_token = await match.idToken(nonce)
        return new Response(JSON.stringify({ access_token: 'atk', token_type: 'Bearer', id_token, expires_in: 300 }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      void byHost
      return new Response('missing', { status: 404 })
    },
  })
}

async function saveProvider(s: ReturnType<typeof setup>, issuer: string, extra: Record<string, unknown> = {}) {
  const operator = operatorOf(s)
  return await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', {
    display_name: extra.display_name ?? 'Company',
    issuer,
    client_id: extra.client_id ?? 'skewstone',
    client_secret: 'super-secret-value',
    allowed_domains: extra.allowed_domains ?? ['example.org'],
    trust_email: extra.trust_email,
    create_accounts: extra.create_accounts,
    reason: 'The owner asked to add company sign-in.',
  }) as { id: string }
}

async function startFor(s: ReturnType<typeof setup>, providerId: string, next?: string) {
  return await invoke(s.ctx, ANON, 'start_oidc_sign_in', { provider: providerId, next }) as { url: string; binder: string }
}

async function finishWith(s: ReturnType<typeof setup>, fake: FakeIssuer, started: { url: string; binder: string }, plan: TokenPlan = {}, binder: string | undefined = started.binder) {
  fake.plan = plan
  const url = new URL(started.url)
  const state = url.searchParams.get('state') ?? ''
  const nonce = url.searchParams.get('nonce') ?? ''
  const challenge = url.searchParams.get('code_challenge') ?? ''
  const code = `n:${nonce}`
  fake.challenges.set(code, challenge)
  return await invoke(s.ctx, ANON, 'finish_oidc_sign_in', { code, state, binder }) as { error?: string; token?: string; next?: string; user?: { id: string } }
}

describe('oidc sign-in', () => {
  let fake: FakeIssuer

  beforeEach(async () => {
    env('SITEBUILDER_SECRET_KEY', KEY)
    env('SITEBUILDER_ORIGIN', 'https://builder.example.org')
    env('SITEBUILDER_OIDC_ALLOW_PRIVATE', undefined)
    env('SITEBUILDER_DEMO_MODE', undefined)
    fake = await makeIssuer(ISSUER)
    installFakes([fake])
  })
  afterEach(() => {
    setOidcDiscoveryDeps(undefined)
    restoreEnv()
  })

  it('links by email, then by subject after the email changes, and skips TOTP', async () => {
    const s = setup()
    process.env.SITEBUILDER_SECRET_KEY = KEY
    const startedTotp = startTotp(s.ctx, s.publisher.id)
    confirmTotp(s.ctx, s.publisher.id, totpCode(startedTotp.secret, s.clock.now()))
    expect(twoFactorChallenge(s.ctx, s.publisher.id)?.twoFactorRequired).toBe(true)
    const provider = await saveProvider(s, ISSUER)
    const first = await finishWith(s, fake, await startFor(s, provider.id, '/pages'), { email: 'pat@example.org', sub: 'sub-pat' })
    expect(first.error).toBeUndefined()
    expect(first.token).toBeTruthy()
    expect(first.next).toBe('/pages')
    const link = s.install.prepare('SELECT identity_id, subject FROM identity_links').get() as { identity_id: string; subject: string }
    expect(link.identity_id).toBe(s.publisher.id)
    expect(link.subject).toBe('sub-pat')
    s.install.prepare("UPDATE identities SET email = 'pat-new@example.org' WHERE id = ?").run(s.publisher.id)
    const second = await finishWith(s, fake, await startFor(s, provider.id), { email: 'other@example.org', sub: 'sub-pat' })
    expect(second.error).toBeUndefined()
    expect(second.token).toBeTruthy()
    const still = s.install.prepare('SELECT identity_id FROM identity_links WHERE subject = ?').get('sub-pat') as { identity_id: string }
    expect(still.identity_id).toBe(s.publisher.id)
    const sessions = s.install.prepare('SELECT identity_id FROM sessions WHERE identity_id = ?').all(s.publisher.id) as { identity_id: string }[]
    expect(sessions.length).toBeGreaterThan(0)
    const audit = s.install.prepare("SELECT detail FROM audit_events WHERE action = 'auth.login' ORDER BY id DESC LIMIT 1").get() as { detail: string }
    expect(audit.detail).toContain('oidc')
    expect(audit.detail).not.toContain('super-secret')
    expect(JSON.stringify(audit)).not.toMatch(/eyJ/)
  })

  it('refuses a bad nonce, audience, issuer, expiry, signature, unverified email and foreign domain', async () => {
    const s = setup()
    const provider = await saveProvider(s, ISSUER)
    const cases: TokenPlan[] = [
      { nonce: 'wrong-nonce' },
      { aud: 'someone-else' },
      { iss: 'https://other.example.org' },
      { exp: Math.floor(Date.now() / 1000) - 120 },
      { badSig: true },
      { email_verified: false },
      { email: 'pat@outside.test' },
    ]
    for (const plan of cases) {
      const result = await finishWith(s, fake, await startFor(s, provider.id), { email: 'pat@example.org', sub: 'sub-pat', ...plan })
      expect(result.error, JSON.stringify(plan)).toBeTruthy()
      expect(result.token).toBeUndefined()
    }
    expect(s.install.prepare('SELECT COUNT(*) AS n FROM identity_links').get()).toEqual({ n: 0 })
  })

  it('accepts 30 seconds of clock skew and refuses two minutes', async () => {
    const s = setup()
    const provider = await saveProvider(s, ISSUER)
    const now = Math.floor(Date.now() / 1000)
    const ok = await finishWith(s, fake, await startFor(s, provider.id), { email: 'pat@example.org', sub: 'skew-ok', iat: now + 30, exp: now + 330 })
    expect(ok.error).toBeUndefined()
    const bad = await finishWith(s, fake, await startFor(s, provider.id), { email: 'asha@example.org', sub: 'skew-bad', iat: now + 120, exp: now + 420 })
    expect(bad.error).toBeTruthy()
  })

  it('refuses Entra tid mismatch, Google without hd, and Google hd outside the list', async () => {
    const s = setup()
    const entraIss = 'https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111/v2.0'
    const entra = await makeIssuer(entraIss)
    const google = await makeIssuer('https://accounts.google.com')
    installFakes([fake, entra, google])
    const entraProv = await saveProvider(s, entraIss, { display_name: 'Entra' })
    const googleProv = await saveProvider(s, 'https://accounts.google.com', { display_name: 'Google' })
    const tid = await finishWith(s, entra, await startFor(s, entraProv.id), { email: 'pat@example.org', sub: 'e1', tid: '22222222-2222-2222-2222-222222222222' })
    expect(tid.error).toBeTruthy()
    const noHd = await finishWith(s, google, await startFor(s, googleProv.id), { email: 'pat@example.org', sub: 'g1' })
    expect(noHd.error).toBeTruthy()
    const badHd = await finishWith(s, google, await startFor(s, googleProv.id), { email: 'pat@example.org', sub: 'g2', hd: 'other.test' })
    expect(badHd.error).toBeTruthy()
    const good = await finishWith(s, entra, await startFor(s, entraProv.id), { email: 'pat@example.org', sub: 'e2', tid: '11111111-1111-1111-1111-111111111111' })
    expect(good.error).toBeUndefined()
  })

  it('refuses a replayed state, an open redirect, a deactivated identity, and a mix-up of providers', async () => {
    const s = setup()
    const provider = await saveProvider(s, ISSUER)
    const started = await startFor(s, provider.id, 'https://evil.example')
    const stored = s.install.prepare('SELECT next_path FROM oidc_transactions').get() as { next_path: string | null }
    expect(stored.next_path).toBeNull()
    const slash = await startFor(s, provider.id, '//evil.example')
    const stored2 = s.install.prepare('SELECT next_path FROM oidc_transactions ORDER BY created_at DESC').get() as { next_path: string | null }
    expect(stored2.next_path).toBeNull()
    void slash
    const first = await finishWith(s, fake, started, { email: 'pat@example.org', sub: 'sub-pat' })
    expect(first.error).toBeUndefined()
    expect(first.next).toBe('/pages')
    const replay = await invoke(s.ctx, ANON, 'finish_oidc_sign_in', { code: 'n:x', state: new URL(started.url).searchParams.get('state'), binder: started.binder }) as { error?: string }
    expect(replay.error).toBe('expired')

    s.install.prepare("UPDATE identities SET status = 'deactivated' WHERE id = ?").run(s.publisher.id)
    const dead = await finishWith(s, fake, await startFor(s, provider.id), { email: 'pat@example.org', sub: 'sub-pat' })
    expect(dead.error).toBe('refused')

    s.install.prepare("UPDATE identities SET status = 'active' WHERE id = ?").run(s.publisher.id)
    const other = await makeIssuer('https://other-idp.example.org', 'other-client')
    installFakes([fake, other])
    const providerB = await saveProvider(s, 'https://other-idp.example.org', { display_name: 'Other', client_id: 'other-client' })
    const startedA = await startFor(s, provider.id)
    const urlA = new URL(startedA.url)
    other.plan = { email: 'pat@example.org', sub: 'sub-pat' }
    const nonce = urlA.searchParams.get('nonce') ?? ''
    const code = `n:${nonce}`
    other.challenges.set(code, urlA.searchParams.get('code_challenge') ?? '')
    const mixed = await invoke(s.ctx, ANON, 'finish_oidc_sign_in', { code, state: urlA.searchParams.get('state'), binder: startedA.binder }) as { error?: string; token?: string }
    expect(mixed.token).toBeUndefined()
    expect(mixed.error).toBeTruthy()
    void providerB
  })

  it('sends the PKCE verifier, refuses an unknown email, and refuses start in demo mode', async () => {
    const s = setup()
    const provider = await saveProvider(s, ISSUER)
    const started = await startFor(s, provider.id)
    const done = await finishWith(s, fake, started, { email: 'pat@example.org', sub: 'sub-pat' })
    expect(done.error).toBeUndefined()
    expect(fake.lastVerifier.length).toBeGreaterThan(20)
    const unknown = await finishWith(s, fake, await startFor(s, provider.id), { email: 'nobody@example.org', sub: 'sub-nobody' })
    expect(unknown.error).toBe('refused')
    expect(s.install.prepare("SELECT COUNT(*) AS n FROM identities WHERE email = 'nobody@example.org'").get()).toEqual({ n: 0 })
    env('SITEBUILDER_DEMO_MODE', '1')
    expect(await code(() => invoke(s.ctx, ANON, 'start_oidc_sign_in', { provider: provider.id }))).toBe('forbidden')
    await expect(startOidcSignIn(s.ctx, { providerId: provider.id })).rejects.toMatchObject({ code: 'not_found' })
    const listed = invoke(s.ctx, ANON, 'list_oidc_login_providers', {}) as { providers: unknown[] }
    expect(listed.providers).toEqual([])
  })

  it('refuses a callback with no binder or another transaction binder, and stores only the binder hash', async () => {
    const s = setup()
    const provider = await saveProvider(s, ISSUER)
    const started = await startFor(s, provider.id)
    const stored = s.install.prepare('SELECT binder_hash FROM oidc_transactions').get() as { binder_hash: string }
    expect(stored.binder_hash).toBe(createHash('sha256').update(started.binder).digest('hex'))
    expect(stored.binder_hash).not.toBe(started.binder)
    const url = new URL(started.url)
    const code = `n:${url.searchParams.get('nonce') ?? ''}`
    fake.plan = { email: 'pat@example.org', sub: 'sub-pat' }
    fake.challenges.set(code, url.searchParams.get('code_challenge') ?? '')
    const missing = await invoke(s.ctx, ANON, 'finish_oidc_sign_in', { code, state: url.searchParams.get('state') }) as { error?: string; token?: string }
    expect(missing.error).toBe('failed')
    expect(missing.token).toBeUndefined()
    const again = await startFor(s, provider.id)
    const other = await startFor(s, provider.id)
    const swapped = await finishWith(s, fake, again, { email: 'pat@example.org', sub: 'sub-pat' }, other.binder)
    expect(swapped.error).toBe('failed')
    expect(swapped.token).toBeUndefined()
    const ok = await finishWith(s, fake, other, { email: 'pat@example.org', sub: 'sub-pat' })
    expect(ok.error).toBeUndefined()
    expect(ok.token).toBeTruthy()
  })
})
