// Required-SSO domains, JIT accounts, and invite-by-SSO.
import { createHash, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey } from 'jose'
import { jobs } from '../server/db/schema'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { createUser, requestPasswordReset } from '../server/services/auth'
import type { ActingAs } from '../server/services/context'
import { setOidcDiscoveryDeps } from '../server/services/oidc/discovery'
import { REQUIRED_SSO_INVITE, REQUIRED_SSO_LOGIN, invitePasswordAllowed, refuseInvitePassword, refusePasswordLogin } from '../server/services/oidc/required'
import { findPerson, passwordSignIn } from '../server/services/sign-in'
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
  sub?: string
  email?: string | null
  email_verified?: boolean | string | null
}

class FakeIssuer {
  challenges = new Map<string, string>()
  plan: TokenPlan = {}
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
    const claims: Record<string, unknown> = {
      sub: this.plan.sub ?? 'sub-ada',
      nonce,
      email: this.plan.email === undefined ? 'pat@example.org' : this.plan.email,
      email_verified: this.plan.email_verified ?? true,
    }
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(this.issuer)
      .setAudience(this.clientId)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(this.privateKey)
  }
}

async function makeIssuer(issuer: string, clientId = 'skewstone'): Promise<FakeIssuer> {
  const pair = await generateKeyPair('RS256')
  const jwk = await exportJWK(pair.publicKey)
  return new FakeIssuer(issuer, clientId, pair.privateKey, { ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' })
}

function bodyOf(init?: RequestInit): URLSearchParams {
  const raw = init?.body
  if (!raw) return new URLSearchParams()
  if (typeof raw === 'string') return new URLSearchParams(raw)
  if (raw instanceof URLSearchParams) return raw
  return new URLSearchParams(String(raw))
}

function installFakes(issuers: FakeIssuer[]) {
  setOidcDiscoveryDeps({
    resolve: async () => ['1.2.3.4'],
    fetch: async (url, init) => {
      const href = String(url)
      const fake = issuers.find((item) => href.startsWith(item.issuer)) ?? issuers[0]
      if (!fake) return new Response('missing', { status: 404 })
      if (href.includes('/.well-known/openid-configuration')) {
        return new Response(JSON.stringify(fake.discovery()), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (href.includes('/jwks')) {
        return new Response(JSON.stringify({ keys: [fake.publicJwk] }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if ((init?.method ?? 'GET').toUpperCase() === 'POST' && href.includes('/token')) {
        const body = bodyOf(init)
        const verifier = body.get('code_verifier') ?? ''
        const code = body.get('code') ?? ''
        const challenge = fake.challenges.get(code)
        const got = createHash('sha256').update(verifier).digest('base64url')
        if (!challenge || got !== challenge) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400, headers: { 'content-type': 'application/json' } })
        const nonce = code.startsWith('n:') ? code.slice(2) : ''
        const id_token = await fake.idToken(nonce)
        return new Response(JSON.stringify({ access_token: 'atk', token_type: 'Bearer', id_token, expires_in: 300 }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('missing', { status: 404 })
    },
  })
}

async function saveProvider(s: ReturnType<typeof setup>, extra: Record<string, unknown> = {}) {
  const operator = operatorOf(s)
  return await invoke(s.ctx, guiPrincipal(operator), 'create_oidc_provider', {
    display_name: 'Company',
    issuer: ISSUER,
    client_id: 'skewstone',
    client_secret: 'super-secret-value',
    allowed_domains: ['example.org'],
    create_accounts: extra.create_accounts,
    reason: 'The owner asked to add company sign-in.',
  }) as { id: string }
}

async function startFor(s: ReturnType<typeof setup>, providerId: string, invite?: string) {
  return await invoke(s.ctx, ANON, 'start_oidc_sign_in', { provider: providerId, invite }) as { url: string; binder: string }
}

async function finishWith(s: ReturnType<typeof setup>, fake: FakeIssuer, started: { url: string; binder: string }, plan: TokenPlan = {}, binder: string | undefined = started.binder) {
  fake.plan = plan
  const url = new URL(started.url)
  const state = url.searchParams.get('state') ?? ''
  const nonce = url.searchParams.get('nonce') ?? ''
  const challenge = url.searchParams.get('code_challenge') ?? ''
  const code = `n:${nonce}`
  fake.challenges.set(code, challenge)
  return await invoke(s.ctx, ANON, 'finish_oidc_sign_in', { code, state, binder }) as { error?: string; token?: string; next?: string; user?: { id: string; email: string } }
}

describe('oidc enforcement', () => {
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

  it('JIT on creates a site-less person, JIT off refuses, and JIT never duplicates an email', async () => {
    const s = setup()
    const off = await saveProvider(s)
    const refused = await finishWith(s, fake, await startFor(s, off.id), { email: 'newbie@example.org', sub: 'sub-new' })
    expect(refused.error).toBe('refused')
    expect(s.install.prepare("SELECT COUNT(*) AS n FROM identities WHERE email = 'newbie@example.org'").get()).toEqual({ n: 0 })

    await invoke(s.ctx, guiPrincipal(operatorOf(s)), 'update_oidc_provider', { provider_id: off.id, create_accounts: true, reason: 'Allow JIT.' })
    const created = await finishWith(s, fake, await startFor(s, off.id), { email: 'newbie@example.org', sub: 'sub-new' })
    expect(created.error).toBeUndefined()
    expect(created.next).toBe('/no-sites')
    const row = s.install.prepare("SELECT id, status, platform_operator AS op, password_hash AS hash FROM identities WHERE email = 'newbie@example.org'").get() as { id: string; status: string; op: number; hash: string | null }
    expect(row.status).toBe('active')
    expect(row.op).toBe(0)
    expect(row.hash).toBeNull()
    expect(s.install.prepare('SELECT COUNT(*) AS n FROM memberships WHERE identity_id = ?').get(row.id)).toEqual({ n: 0 })
    const audit = s.install.prepare("SELECT action FROM audit_events WHERE action = 'auth.oidc_jit'").get() as { action: string }
    expect(audit.action).toBe('auth.oidc_jit')

    const again = await finishWith(s, fake, await startFor(s, off.id), { email: 'pat@example.org', sub: 'sub-other' })
    expect(again.error).toBeUndefined()
    expect(s.install.prepare("SELECT COUNT(*) AS n FROM identities WHERE email = 'pat@example.org'").get()).toEqual({ n: 1 })
    expect(again.user?.id).toBe(s.publisher.id)
  })

  it('required domain blocks password login, reset and invite accept; operators keep a password', async () => {
    const s = setup()
    const operator = operatorOf(s)
    await saveProvider(s)
    await invoke(s.ctx, guiPrincipal(operator), 'set_oidc_required_domains', { domains: ['example.org'], reason: 'Require company sign-in.' })

    expect(() => refusePasswordLogin(s.ctx, 'pat@example.org')).toThrow(REQUIRED_SSO_LOGIN)
    expect(() => refusePasswordLogin(s.ctx, 'nobody@example.org')).toThrow(REQUIRED_SSO_LOGIN)
    expect(() => refusePasswordLogin(s.ctx, 'spencer@example.org')).not.toThrow()
    expect(findPerson(s.ctx, 'spencer@example.org', 'a-long-test-password')?.id).toBe(s.admin.id)
    expect(passwordSignIn(s.ctx, 'spencer@example.org', 'a-long-test-password')?.id).toBe(s.admin.id)
    // A wrong operator password reads the same as a non-operator, so the reply does not reveal operators.
    expect(() => passwordSignIn(s.ctx, 'spencer@example.org', 'wrong-password-here')).toThrow(REQUIRED_SSO_LOGIN)
    expect(() => passwordSignIn(s.ctx, 'pat@example.org', 'wrong-password-here')).toThrow(REQUIRED_SSO_LOGIN)
    expect(() => passwordSignIn(s.ctx, 'nobody@example.org', 'wrong-password-here')).toThrow(REQUIRED_SSO_LOGIN)

    const before = s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'send_email')).all()
    requestPasswordReset(s.ctx, 'pat@example.org')
    requestPasswordReset(s.ctx, 'nobody@example.org')
    const after = s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'send_email')).all()
    expect(after).toHaveLength(before.length)
    requestPasswordReset(s.ctx, 'spencer@example.org')
    expect(s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'send_email')).all().length).toBe(before.length + 1)

    const invited = createUser(s.ctx, { email: 'lee@example.org', name: 'Lee', role: 'publisher' })
    expect(invited.inviteToken).toBeTruthy()
    expect(invitePasswordAllowed(s.ctx, invited.inviteToken!)).toBe(false)
    expect(() => refuseInvitePassword(s.ctx, invited.inviteToken!)).toThrow(REQUIRED_SSO_INVITE)
    const refusal = s.install.prepare("SELECT action FROM audit_events WHERE action = 'auth.oidc_required'").all() as { action: string }[]
    expect(refusal.length).toBeGreaterThan(0)
  })

  it('refuses required domains that would leave no operator able to use a password', async () => {
    const s = setup()
    const operator = operatorOf(s)
    s.install.prepare('UPDATE identities SET password_hash = NULL WHERE id = ?').run(s.admin.id)
    await expect(async () => {
      await invoke(s.ctx, guiPrincipal(operator), 'set_oidc_required_domains', { domains: ['example.org'], reason: 'Require company sign-in.' })
    }).rejects.toMatchObject({
      code: 'invalid_state',
    })
    const hash = s.install.prepare('SELECT password_hash FROM identities WHERE id = ?').pluck().get(s.publisher.id)
    s.install.prepare('UPDATE identities SET password_hash = ? WHERE id = ?').run(hash, s.admin.id)
    const savedDomains = await invoke(s.ctx, guiPrincipal(operator), 'set_oidc_required_domains', { domains: ['example.org'], reason: 'Require company sign-in.' }) as { requiredDomains: string[] }
    expect(savedDomains.requiredDomains).toEqual(['example.org'])
  })

  it('invite-by-SSO links the matching email, refuses a mismatch, replay and unbound callback', async () => {
    const s = setup()
    const provider = await saveProvider(s)
    const invited = createUser(s.ctx, { email: 'lee@example.org', name: 'Lee', role: 'publisher' })
    const token = invited.inviteToken!
    const started = await startFor(s, provider.id, token)
    const stored = s.install.prepare('SELECT invite_token_hash FROM oidc_transactions').get() as { invite_token_hash: string }
    expect(stored.invite_token_hash).toBe(createHash('sha256').update(token).digest('hex'))
    expect(stored.invite_token_hash).not.toBe(token)

    const mismatch = await finishWith(s, fake, started, { email: 'pat@example.org', sub: 'sub-lee' })
    expect(mismatch.error).toBe('invite_mismatch')
    expect(mismatch.token).toBeUndefined()
    expect(s.install.prepare("SELECT status FROM identities WHERE email = 'lee@example.org'").get()).toEqual({ status: 'invited' })
    expect(s.install.prepare('SELECT COUNT(*) AS n FROM identity_links').get()).toEqual({ n: 0 })

    const unboundStart = await startFor(s, provider.id, token)
    const unbound = await finishWith(s, fake, unboundStart, { email: 'lee@example.org', sub: 'sub-lee' }, 'wrong-binder')
    expect(unbound.error).toBe('failed')

    const okStart = await startFor(s, provider.id, token)
    const ok = await finishWith(s, fake, okStart, { email: 'lee@example.org', sub: 'sub-lee' })
    expect(ok.error).toBeUndefined()
    expect(ok.token).toBeTruthy()
    expect(s.install.prepare("SELECT status, password_hash AS hash FROM identities WHERE email = 'lee@example.org'").get()).toEqual({ status: 'active', hash: null })
    const inviteAudit = s.install.prepare("SELECT action FROM audit_events WHERE action = 'auth.oidc_invite'").get() as { action: string }
    expect(inviteAudit.action).toBe('auth.oidc_invite')

    const replay = await invoke(s.ctx, ANON, 'finish_oidc_sign_in', { code: 'n:x', state: new URL(okStart.url).searchParams.get('state'), binder: okStart.binder }) as { error?: string }
    expect(replay.error).toBe('expired')
  })

  it('still refuses a deactivated identity on SSO', async () => {
    const s = setup()
    const provider = await saveProvider(s)
    s.install.prepare("UPDATE identities SET status = 'deactivated' WHERE id = ?").run(s.publisher.id)
    const dead = await finishWith(s, fake, await startFor(s, provider.id), { email: 'pat@example.org', sub: 'sub-pat' })
    expect(dead.error).toBe('refused')
  })
})
