// Invite mail for a required-SSO domain names the company button and keeps the invite link.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../server/services/auth'
import { createEmailHandler, outboxMailer, resolveMailer } from '../server/services/email'
import { setMailHttp, type MailHttp } from '../server/services/gmail'
import { inviteAndNotify } from '../server/services/site-admin'
import { insertOidcProvider } from '../server/repos/oidc-providers'
import { writeInstallSecret } from '../server/repos/install-secrets'
import { writeInstallSetting } from '../server/repos/install-settings'
import { encryptSecret, secretKeyFromEnv } from '../server/services/auth'
import { enqueueJob, runJobsOnce } from '../server/services/jobs'
import { setup } from './helpers'

const KEY = randomBytes(32).toString('base64')
const ORIGIN = 'https://builder.example.org'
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

function jsonHttp(routes: Record<string, { status?: number; body: unknown } | ((init?: RequestInit) => { status?: number; body: unknown })>): MailHttp {
  return async (url, init) => {
    const fn = routes[url]
    if (!fn) return { status: 404, json: async () => ({}), text: async () => 'not found' }
    const res = typeof fn === 'function' ? fn(init) : fn
    return {
      status: res.status ?? 200,
      json: async () => res.body,
      text: async () => (typeof res.body === 'string' ? res.body : JSON.stringify(res.body)),
    }
  }
}

function requireCompany(s: ReturnType<typeof setup>, displayName = 'Company') {
  const now = s.clock.now().toISOString()
  insertOidcProvider(s.install, {
    id: 'oidc_company',
    displayName,
    issuer: 'https://idp.example.org',
    clientId: 'skewstone',
    scopes: 'openid email',
    allowedDomains: ['example.org'],
    createAccounts: false,
    trustEmail: false,
    enabled: true,
    entraTenant: null,
    requireHd: false,
    createdAt: now,
    updatedAt: now,
  })
  writeInstallSetting(s.install, 'oidc.required_domains', JSON.stringify(['example.org']), s.clock.now())
}

function connectInstall(s: ReturnType<typeof setup>, from: string) {
  const key = secretKeyFromEnv(KEY)
  writeInstallSetting(s.install, 'mail.googleClientId', JSON.stringify('install.apps.googleusercontent.com'), s.clock.now())
  writeInstallSetting(s.install, 'mail.from', JSON.stringify(from), s.clock.now())
  writeInstallSetting(s.install, 'mail.googleAccount', JSON.stringify(from), s.clock.now())
  writeInstallSecret(s.install, 'google_oauth_client_secret', encryptSecret(key, 'install-secret'))
  writeInstallSecret(s.install, 'gmail_oauth', encryptSecret(key, JSON.stringify({ refreshToken: 'irt', accessToken: 'iat', expiry: new Date(s.clock.t + 3_600_000).toISOString(), email: from })))
}

async function sendQueued(s: ReturnType<typeof setup>, dir: string) {
  await runJobsOnce(s.ctx, { send_email: createEmailHandler({ mailer: outboxMailer(dir), baseUrl: ORIGIN }) })
  const files = readdirSync(dir)
  expect(files.length).toBeGreaterThan(0)
  return JSON.parse(readFileSync(join(dir, files[0]!), 'utf8')) as { to: string; text: string }
}

describe('invite mail for required company sign-in', () => {
  beforeEach(() => {
    env('SITEBUILDER_ORIGIN', ORIGIN)
    env('SITEBUILDER_SECRET_KEY', KEY)
  })
  afterEach(() => {
    setMailHttp(undefined)
    restoreEnv()
  })

  it('still asks a normal invite to choose a password', async () => {
    const s = setup()
    const dir = mkdtempSync(join(tmpdir(), 'sb-invite-'))
    createUser(s.ctx, { email: 'new@example.org', name: 'New', role: 'designer' })
    const user = s.ctx.db.select().from((await import('../server/db/schema')).users).all().find((u) => u.email === 'new@example.org')!
    enqueueJob(s.ctx, 'send_email', { kind: 'invite', userId: user.id })
    const mail = await sendQueued(s, dir)
    expect(mail.text).toContain('Choose a password here')
    expect(mail.text).toContain(`${ORIGIN}/invite#token=`)
    expect(mail.text).not.toContain('company sign-in')
  })

  it('tells a site invite in a required domain to use the company button', async () => {
    const s = setup()
    requireCompany(s)
    const dir = mkdtempSync(join(tmpdir(), 'sb-invite-'))
    env('SITEBUILDER_MAIL_OUTBOX', dir)
    inviteAndNotify(s.ctx, s.admin, { email: 'lee@example.org', name: 'Lee', role: 'publisher' })
    const mail = await sendQueued(s, dir)
    expect(mail.to).toBe('lee@example.org')
    expect(mail.text).toContain('Sign in with Company')
    expect(mail.text).toContain(`${ORIGIN}/invite#token=`)
    expect(mail.text).not.toContain('Choose a password')
  })

  it('tells a global invite in a required domain to use the company button', async () => {
    const s = setup()
    requireCompany(s, 'Staff SSO')
    s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
    const operator = { id: s.admin.id, role: 'admin' as const, isOperator: true }
    const dir = mkdtempSync(join(tmpdir(), 'sb-invite-'))
    env('SITEBUILDER_MAIL_OUTBOX', dir)
    inviteAndNotify(s.ctx, operator, { email: 'patlee@example.org', name: 'Pat Lee', role: 'designer', site_id: s.ctx.siteId })
    const mail = await sendQueued(s, dir)
    expect(mail.to).toBe('patlee@example.org')
    expect(mail.text).toContain('Sign in with Staff SSO')
    expect(mail.text).toContain(`${ORIGIN}/invite#token=`)
    expect(mail.text).not.toContain('Choose a password')
  })

  it('keeps a password invite for an operator in a required domain', async () => {
    const s = setup()
    requireCompany(s)
    s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
    const operator = { id: s.admin.id, role: 'admin' as const, isOperator: true }
    const dir = mkdtempSync(join(tmpdir(), 'sb-invite-'))
    env('SITEBUILDER_MAIL_OUTBOX', dir)
    inviteAndNotify(s.ctx, operator, { email: 'host@example.org', name: 'Host', role: 'none', isOperator: true, site_id: s.ctx.siteId })
    const mail = await sendQueued(s, dir)
    expect(mail.to).toBe('host@example.org')
    expect(mail.text).toContain('Choose a password here')
  })

  it('sends the company-sign-in invite through the install mailer fallback', async () => {
    env('NODE_ENV', 'production')
    env('SITEBUILDER_MAIL_OUTBOX', undefined)
    const s = setup()
    requireCompany(s)
    connectInstall(s, 'install@example.org')
    let mime = ''
    setMailHttp(jsonHttp({
      'https://oauth2.googleapis.com/token': { body: { access_token: 'iat2', expires_in: 3600 } },
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send': (init) => {
        mime = Buffer.from(JSON.parse(String(init?.body ?? '{}')).raw, 'base64url').toString('utf8')
        return { body: { id: '1' } }
      },
    }))
    inviteAndNotify(s.ctx, s.admin, { email: 'newbie@example.org', name: 'Newbie', role: 'designer' })
    await runJobsOnce(s.ctx, { send_email: createEmailHandler({ getMailer: resolveMailer, baseUrl: ORIGIN }) })
    expect(mime).toContain('Sign in with Company')
    expect(mime).toContain('/invite#token=')
    expect(mime).not.toContain('Choose a password')
  })
})
