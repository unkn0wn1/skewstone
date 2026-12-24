// Install mailer (ADR 0037): fallback, from-address rule, pin, and the site status sentence.
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { secrets } from '../server/db/schema'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { encryptSecret, secretKeyFromEnv, setSecret } from '../server/services/auth'
import type { ActingAs } from '../server/services/context'
import { resolveMailer } from '../server/services/email'
import { setMailHttp, type MailHttp } from '../server/services/gmail'
import { finishInstallGoogleConnect, sendInstallTestEmail, startInstallGoogleConnect, updateInstallMail } from '../server/services/install-mail'
import { inviteAndNotify } from '../server/services/site-admin'
import { getSettings, updateSettings } from '../server/services/settings'
import { writeInstallSecret } from '../server/repos/install-secrets'
import { writeInstallSetting } from '../server/repos/install-settings'
import { callOperation, code } from './agent-helpers'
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

function connectSite(s: ReturnType<typeof setup>, from: string) {
  updateSettings(s.ctx, s.admin, { mail: { googleClientId: 'site.apps.googleusercontent.com', from } })
  setSecret(s.ctx, secretKeyFromEnv(KEY), 'google_oauth_client_secret', 'site-secret', s.admin.id)
  setSecret(s.ctx, secretKeyFromEnv(KEY), 'gmail_oauth', JSON.stringify({ refreshToken: 'rt', accessToken: 'at', expiry: new Date(s.clock.t + 3_600_000).toISOString(), email: from }), s.admin.id)
}

function connectInstall(s: ReturnType<typeof setup>, from: string) {
  const key = secretKeyFromEnv(KEY)
  writeInstallSetting(s.install, 'mail.googleClientId', JSON.stringify('install.apps.googleusercontent.com'), s.clock.now())
  writeInstallSetting(s.install, 'mail.from', JSON.stringify(from), s.clock.now())
  writeInstallSetting(s.install, 'mail.googleAccount', JSON.stringify(from), s.clock.now())
  writeInstallSecret(s.install, 'google_oauth_client_secret', encryptSecret(key, 'install-secret'))
  writeInstallSecret(s.install, 'gmail_oauth', encryptSecret(key, JSON.stringify({ refreshToken: 'irt', accessToken: 'iat', expiry: new Date(s.clock.t + 3_600_000).toISOString(), email: from })))
}

function mimeOf(raw: string): string {
  return Buffer.from(raw, 'base64url').toString('utf8')
}

describe('install mailer', () => {
  beforeEach(() => {
    env('SITEBUILDER_SECRET_KEY', KEY)
    env('SITEBUILDER_ORIGIN', ORIGIN)
    env('SITEBUILDER_MAIL_OUTBOX', undefined)
    env('NODE_ENV', 'production')
    setMailHttp(undefined)
  })
  afterEach(() => {
    setMailHttp(undefined)
    restoreEnv()
  })

  it('uses the site mailer when the site is connected, even if the install mailer is too', async () => {
    const s = setup()
    connectSite(s, 'site@example.org')
    connectInstall(s, 'install@example.org')
    let from = ''
    setMailHttp(jsonHttp({
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send': (init) => {
        from = mimeOf(JSON.parse(String(init?.body ?? '{}')).raw)
        return { body: { id: '1' } }
      },
    }))
    await resolveMailer(s.ctx)!.send({ to: 'a@example.org', subject: 'Hi', text: 'Yo' })
    expect(from).toContain('From: site@example.org')
    expect(from).not.toContain('From: install@example.org')
  })

  it('uses the install from-address when the site has no mailer and no from of its own', async () => {
    const s = setup()
    connectInstall(s, 'install@example.org')
    let mime = ''
    setMailHttp(jsonHttp({
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send': (init) => {
        mime = mimeOf(JSON.parse(String(init?.body ?? '{}')).raw)
        return { body: { id: '1' } }
      },
    }))
    await resolveMailer(s.ctx)!.send({ to: 'a@example.org', subject: 'Hi', text: 'Yo' })
    expect(mime).toContain('From: install@example.org')
  })

  it('sends from the site address when the site has one and no mailer of its own', async () => {
    const s = setup()
    connectInstall(s, 'install@example.org')
    updateSettings(s.ctx, s.admin, { mail: { from: 'hello@site.example.org' } })
    let mime = ''
    setMailHttp(jsonHttp({
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send': (init) => {
        mime = mimeOf(JSON.parse(String(init?.body ?? '{}')).raw)
        return { body: { id: '1' } }
      },
    }))
    await resolveMailer(s.ctx)!.send({ to: 'a@example.org', subject: 'Hi', text: 'Yo' })
    expect(mime).toContain('From: hello@site.example.org')
  })

  it('falls back to the install default and sets reply-to when the transport refuses the site address', async () => {
    const s = setup()
    connectInstall(s, 'install@example.org')
    updateSettings(s.ctx, s.admin, { mail: { from: 'hello@site.example.org' } })
    const sent: string[] = []
    setMailHttp(jsonHttp({
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send': (init) => {
        const mime = mimeOf(JSON.parse(String(init?.body ?? '{}')).raw)
        sent.push(mime)
        if (mime.includes('From: hello@site.example.org')) return { status: 400, body: { error: 'invalid from' } }
        return { body: { id: '1' } }
      },
    }))
    await resolveMailer(s.ctx)!.send({ to: 'a@example.org', subject: 'Hi', text: 'Yo' })
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain('From: install@example.org')
    expect(sent[1]).toContain('Reply-To: hello@site.example.org')
    expect(getSettings(s.ctx).mail.fromRefused).toBe(true)
    expect(getSettings(s.ctx).mail.mailerInUse).toBe('The install mailer (from install@example.org)')
  })

  it('names the mailer in use on the site settings', () => {
    const s = setup()
    expect(getSettings(s.ctx).mail.mailerInUse).toBe('No mailer')
    connectInstall(s, 'install@example.org')
    expect(getSettings(s.ctx).mail.mailerInUse).toBe('The install mailer (from install@example.org)')
    connectSite(s, 'site@example.org')
    expect(getSettings(s.ctx).mail.mailerInUse).toBe('This site')
  })

  it('returns emailConfigured false on invite when neither mailer is set', () => {
    const s = setup()
    const invited = inviteAndNotify(s.ctx, s.admin, { email: 'new@example.org', name: 'New', role: 'designer' })
    expect(invited.emailConfigured).toBe(false)
    expect(invited.inviteUrl).toContain('/invite#token=')
  })

  it('sends the invite when only the install mailer is set', () => {
    const s = setup()
    connectInstall(s, 'install@example.org')
    const invited = inviteAndNotify(s.ctx, s.admin, { email: 'new@example.org', name: 'New', role: 'designer' })
    expect(invited.emailConfigured).toBeUndefined()
    expect(invited.inviteUrl).toBeUndefined()
  })

  it('lets an operator read and change the install mailer, and refuses a site admin and a pinned token', async () => {
    const s = setup()
    s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
    const operator: ActingAs = { id: s.admin.id, role: 'admin', isOperator: true }
    const read = invoke(s.ctx, guiPrincipal(operator), 'get_install_mail', {}) as { googleConnected: boolean; googleRedirectUri: string; googleWorkspaceDomain: string | null; affordances: { copyGoogleRedirectUri: boolean } }
    expect(read.googleConnected).toBe(false)
    expect(read.googleRedirectUri).toBe(`${ORIGIN}/api/v1/install/mail/google/callback`)
    expect(read.googleWorkspaceDomain).toBeNull()
    expect(read.affordances.copyGoogleRedirectUri).toBe(true)
    invoke(s.ctx, guiPrincipal(operator), 'update_install_mail', { from: 'install@example.org', reason: 'The owner asked to set the from address.' })
    expect((invoke(s.ctx, guiPrincipal(operator), 'get_install_mail', {}) as { from: string }).from).toBe('install@example.org')
    expect(await code(() => invoke(s.ctx, guiPrincipal(s.admin), 'get_install_mail', {}))).toBe('forbidden')
    const made = createAgentToken(s.ctx, operator, { name: 'Pinned', access: 'draft', siteIds: [s.ctx.siteId] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    expect(await code(() => callOperation(s.ctx, agent, 'update_install_mail', { from: 'other@example.org', reason: 'Trying to change install mail.' }))).toBe('forbidden')
  })

  it('stores the Google grant in install.db, not in the site secrets', async () => {
    const s = setup()
    s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
    const operator: ActingAs = { id: s.admin.id, role: 'admin', isOperator: true }
    invoke(s.ctx, guiPrincipal(operator), 'update_install_mail', { google_client_id: 'install.apps.googleusercontent.com', google_client_secret: 'install-secret', reason: 'The owner added the Google client.' })
    const { url } = startInstallGoogleConnect(s.ctx, operator)
    expect(new URL(url).searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/v1/install/mail/google/callback`)
    expect(new URL(url).searchParams.get('prompt')).toBe('select_account consent')
    const state = new URL(url).searchParams.get('state')!
    setMailHttp(jsonHttp({
      'https://oauth2.googleapis.com/token': { body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600 } },
      'https://www.googleapis.com/oauth2/v2/userinfo': { body: { email: 'install@example.org' } },
    }))
    await finishInstallGoogleConnect(s.ctx, operator, { code: 'auth-code', state })
    expect(s.install.prepare('SELECT name FROM install_secrets WHERE name = ?').get('gmail_oauth')).toBeTruthy()
    expect(s.ctx.db.select().from(secrets).where(eq(secrets.name, 'gmail_oauth')).all()).toEqual([])
    expect(getSettings(s.ctx).mail.googleConnected).toBe(false)
    expect(getSettings(s.ctx).mail.mailerInUse).toBe('The install mailer (from install@example.org)')
  })

  it('adds hd for an install Workspace domain, and refuses an account outside it', async () => {
    const s = setup()
    s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
    const operator: ActingAs = { id: s.admin.id, role: 'admin', isOperator: true }
    invoke(s.ctx, guiPrincipal(operator), 'update_install_mail', { google_client_id: 'install.apps.googleusercontent.com', google_client_secret: 'install-secret', google_workspace_domain: '@Example.ORG', reason: 'The owner limited install mail to the Workspace domain.' })
    expect((invoke(s.ctx, guiPrincipal(operator), 'get_install_mail', {}) as { googleWorkspaceDomain: string }).googleWorkspaceDomain).toBe('example.org')
    const { url } = startInstallGoogleConnect(s.ctx, operator)
    expect(new URL(url).searchParams.get('hd')).toBe('example.org')
    const state = new URL(url).searchParams.get('state')!
    setMailHttp(jsonHttp({
      'https://oauth2.googleapis.com/token': { body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600 } },
      'https://www.googleapis.com/oauth2/v2/userinfo': { body: { email: 'install@other.org' } },
    }))
    await expect(finishInstallGoogleConnect(s.ctx, operator, { code: 'auth-code', state })).rejects.toThrow(/not in example.org/)
    expect(s.install.prepare('SELECT name FROM install_secrets WHERE name = ?').get('gmail_oauth')).toBeFalsy()
  })

  it('refuses install mail mutations and test sends in demo mode', async () => {
    const s = setup()
    s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
    const operator: ActingAs = { id: s.admin.id, role: 'admin', isOperator: true }
    connectInstall(s, 'install@example.org')
    env('SITEBUILDER_DEMO_MODE', '1')
    expect(() => updateInstallMail(s.ctx, operator, { from: 'evil@example.org' })).toThrow(/Mail settings are turned off on the public demo/)
    expect(() => updateInstallMail(s.ctx, operator, { googleClientSecret: 'secret' })).toThrow(/Mail settings are turned off on the public demo/)
    expect(() => startInstallGoogleConnect(s.ctx, operator)).toThrow(/Mail settings are turned off on the public demo/)
    await expect(finishInstallGoogleConnect(s.ctx, operator, { code: 'c', state: 's' })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(sendInstallTestEmail(s.ctx, operator, 'victim@example.org')).rejects.toMatchObject({ code: 'forbidden' })
    expect(await code(() => invoke(s.ctx, guiPrincipal(operator), 'update_install_mail', { from: 'evil@example.org', reason: 'Trying to update mail.' }))).toBe('forbidden')
    expect(await code(() => invoke(s.ctx, guiPrincipal(operator), 'send_install_mail_test', { to: 'victim@example.org', reason: 'Trying to send test.' }))).toBe('forbidden')
    expect(await code(() => invoke(s.ctx, guiPrincipal(operator), 'start_install_mail_connect', { reason: 'Trying to connect.' }))).toBe('forbidden')
    expect(await code(() => invoke(s.ctx, guiPrincipal(operator), 'finish_install_mail_connect', { code: 'c', state: 's' }))).toBe('forbidden')
  })
})
