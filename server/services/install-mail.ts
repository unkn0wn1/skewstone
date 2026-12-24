// Install-level mailer (ADR 0037). Same Gmail transport as a site. Secrets live in install.db.
import { createHmac, randomBytes } from 'node:crypto'
import { decryptSecret, encryptSecret, secretKeyFromEnv } from './auth'
import { audit } from './audit'
import type { ActingAs, ServiceCtx } from './context'
import { demoMode } from './demo-mode'
import type { EmailMessage, Mailer } from './email'
import { AppError } from './errors'
import { builderOrigin, GMAIL_SCOPES, mailHttp, rfc822, type GmailTokens } from './gmail'
import { assertWorkspaceAccount, parseWorkspaceDomain } from './mail-workspace'
import { findIdentity } from '../repos/identities'
import { installDb } from '../repos/install-link'
import { deleteInstallSecret, hasInstallSecret, readInstallSecret, writeInstallSecret } from '../repos/install-secrets'
import { readInstallSetting, writeInstallSetting } from '../repos/install-settings'
import { findSiteSettings, writeSiteSettings } from '../repos/sites'
import { readSettings } from '../../shared/settings'

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo'
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
const STATE_TTL_MS = 10 * 60_000
const SECRET_CLIENT = 'google_oauth_client_secret'
const SECRET_GMAIL = 'gmail_oauth'
const KEY_FROM = 'mail.from'
const KEY_REPLY = 'mail.replyTo'
const KEY_CLIENT = 'mail.googleClientId'
const KEY_ACCOUNT = 'mail.googleAccount'
const KEY_DOMAIN = 'mail.googleWorkspaceDomain'
const KEY_OAUTH = 'mail.oauth'

export interface InstallMailView {
  transport: 'gmail' | 'none'
  googleConnected: boolean
  googleAccount: string | null
  from: string | null
  replyTo: string | null
  googleClientId: string | null
  clientSecretSet: boolean
  googleRedirectUri: string
  googleWorkspaceDomain: string | null
  affordances: { copyGoogleRedirectUri: true }
}

function installOf(ctx: ServiceCtx) {
  return installDb(ctx.db)
}

function secretKey(): Buffer {
  return secretKeyFromEnv(process.env.SITEBUILDER_SECRET_KEY)
}

function setting(ctx: ServiceCtx, key: string): string | null {
  const raw = readInstallSetting(installOf(ctx), key)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === 'string' ? parsed : raw
  } catch {
    return raw
  }
}

function putSetting(ctx: ServiceCtx, key: string, value: string | null): void {
  writeInstallSetting(installOf(ctx), key, value === null ? null : JSON.stringify(value), ctx.now())
}

function readSecret(ctx: ServiceCtx, name: string): string | null {
  let key: Buffer
  try {
    key = secretKey()
  } catch {
    return null
  }
  const stored = readInstallSecret(installOf(ctx), name)
  return stored ? decryptSecret(key, stored) : null
}

function refuseDemoMail(): void {
  if (demoMode()) throw new AppError('forbidden', 'Mail settings are turned off on the public demo.')
}

function writeSecret(ctx: ServiceCtx, name: string, value: string): void {
  refuseDemoMail()
  writeInstallSecret(installOf(ctx), name, encryptSecret(secretKey(), value))
}

export function installGoogleCallbackUrl(): string {
  return `${builderOrigin()}/api/v1/install/mail/google/callback`
}

export function installGoogleClientId(ctx: ServiceCtx): string | null {
  return setting(ctx, KEY_CLIENT) || process.env.SITEBUILDER_GOOGLE_OAUTH_CLIENT_ID || null
}

function installGoogleClientSecret(ctx: ServiceCtx): string | null {
  return readSecret(ctx, SECRET_CLIENT) || process.env.SITEBUILDER_GOOGLE_OAUTH_CLIENT_SECRET || null
}

export function isInstallGmailConnected(ctx: ServiceCtx): boolean {
  return hasInstallSecret(installOf(ctx), SECRET_GMAIL)
}

export function readInstallGmailTokens(ctx: ServiceCtx): GmailTokens | null {
  const raw = readSecret(ctx, SECRET_GMAIL)
  if (!raw) return null
  const parsed = JSON.parse(raw) as GmailTokens
  if (!parsed.refreshToken || !parsed.accessToken || !parsed.email) return null
  return parsed
}

export function installDefaultFrom(ctx: ServiceCtx): string | null {
  const tokens = readInstallGmailTokens(ctx)
  return setting(ctx, KEY_FROM) || tokens?.email || setting(ctx, KEY_ACCOUNT)
}

export function readInstallMail(ctx: ServiceCtx): InstallMailView {
  const connected = isInstallGmailConnected(ctx)
  return {
    transport: connected ? 'gmail' : 'none',
    googleConnected: connected,
    googleAccount: setting(ctx, KEY_ACCOUNT),
    from: setting(ctx, KEY_FROM) || setting(ctx, KEY_ACCOUNT),
    replyTo: setting(ctx, KEY_REPLY),
    googleClientId: setting(ctx, KEY_CLIENT),
    clientSecretSet: hasInstallSecret(installOf(ctx), SECRET_CLIENT),
    googleRedirectUri: installGoogleCallbackUrl(),
    googleWorkspaceDomain: setting(ctx, KEY_DOMAIN),
    affordances: { copyGoogleRedirectUri: true },
  }
}

export function installWorkspaceDomain(ctx: ServiceCtx): string | null {
  const raw = setting(ctx, KEY_DOMAIN)
  return raw ? parseWorkspaceDomain(raw) : null
}

export function updateInstallMail(ctx: ServiceCtx, actor: ActingAs, patch: { from?: string | null; replyTo?: string | null; googleClientId?: string | null; googleClientSecret?: string; googleWorkspaceDomain?: string | null; disconnect?: boolean }): InstallMailView {
  refuseDemoMail()
  if (patch.from !== undefined) putSetting(ctx, KEY_FROM, patch.from)
  if (patch.replyTo !== undefined) putSetting(ctx, KEY_REPLY, patch.replyTo)
  if (patch.googleClientId !== undefined) putSetting(ctx, KEY_CLIENT, patch.googleClientId)
  if (patch.googleClientSecret) writeSecret(ctx, SECRET_CLIENT, patch.googleClientSecret)
  if (patch.googleWorkspaceDomain !== undefined) putSetting(ctx, KEY_DOMAIN, parseWorkspaceDomain(patch.googleWorkspaceDomain))
  if (patch.disconnect) disconnectInstallGoogle(ctx, actor)
  audit(ctx, actor, 'install.mail_updated', { type: 'install', id: 'mail' }, { from: patch.from, replyTo: patch.replyTo, googleClientId: patch.googleClientId, googleWorkspaceDomain: patch.googleWorkspaceDomain, secret: !!patch.googleClientSecret, disconnect: !!patch.disconnect })
  return readInstallMail(ctx)
}

function signState(payload: object, key: Buffer): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const mac = createHmac('sha256', key).update(body).digest('base64url')
  return `${body}.${mac}`
}

function timingSafeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!
  return diff === 0
}

function readState(state: string, key: Buffer): { userId: string; iat: number; nonce: string } {
  const [body, mac] = state.split('.')
  if (!body || !mac) throw new AppError('validation_failed', 'That Google sign-in link is not valid. Start again from Global, Mail.')
  const expected = createHmac('sha256', key).update(body).digest('base64url')
  if (expected.length !== mac.length || !timingSafeEqualString(expected, mac)) {
    throw new AppError('validation_failed', 'That Google sign-in link is not valid. Start again from Global, Mail.')
  }
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { userId?: string; iat?: number; purpose?: string; nonce?: string }
  if (payload.purpose !== 'install_gmail_oauth' || !payload.userId || !payload.iat || !payload.nonce) {
    throw new AppError('validation_failed', 'That Google sign-in link is not valid. Start again from Global, Mail.')
  }
  if (Date.now() - payload.iat > STATE_TTL_MS) {
    throw new AppError('validation_failed', 'That Google sign-in link has expired. Start again from Global, Mail.')
  }
  return { userId: payload.userId, iat: payload.iat, nonce: payload.nonce }
}

function consumeOAuthState(ctx: ServiceCtx, nonce: string, userId: string): void {
  const raw = readInstallSetting(installOf(ctx), KEY_OAUTH)
  writeInstallSetting(installOf(ctx), KEY_OAUTH, null, ctx.now())
  if (!raw) throw new AppError('validation_failed', 'That Google sign-in link has already been used. Start again from Global, Mail.')
  const row = JSON.parse(raw) as { nonce?: string; userId?: string; expiresAt?: string }
  if (row.nonce !== nonce || row.userId !== userId || !row.expiresAt || row.expiresAt < ctx.now().toISOString()) {
    throw new AppError('validation_failed', 'That Google sign-in link has already been used. Start again from Global, Mail.')
  }
}

export function startInstallGoogleConnect(ctx: ServiceCtx, actor: ActingAs): { url: string } {
  refuseDemoMail()
  const clientId = installGoogleClientId(ctx)
  if (!clientId) throw new AppError('not_set_up', 'Add a Google OAuth client id in Global, Mail first.')
  let key: Buffer
  try {
    key = secretKey()
  } catch {
    throw new AppError('not_set_up', 'SITEBUILDER_SECRET_KEY is not set on the server, so Google Workspace cannot be connected yet.')
  }
  if (!installGoogleClientSecret(ctx)) throw new AppError('not_set_up', 'Add the Google OAuth client secret in Global, Mail first.')
  const nonce = randomBytes(16).toString('base64url')
  const iat = Date.now()
  writeInstallSetting(installOf(ctx), KEY_OAUTH, JSON.stringify({ nonce, userId: actor.id, expiresAt: new Date(iat + STATE_TTL_MS).toISOString() }), ctx.now())
  const state = signState({ purpose: 'install_gmail_oauth', userId: actor.id, iat, nonce }, key)
  const url = new URL(AUTH_URL)
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', installGoogleCallbackUrl())
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', GMAIL_SCOPES)
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', 'select_account consent')
  url.searchParams.set('include_granted_scopes', 'false')
  url.searchParams.set('state', state)
  const hosted = installWorkspaceDomain(ctx)
  if (hosted) url.searchParams.set('hd', hosted)
  return { url: url.toString() }
}

export async function finishInstallGoogleConnect(ctx: ServiceCtx, actor: ActingAs | undefined, input: { code?: string; state?: string; error?: string }): Promise<{ email: string }> {
  refuseDemoMail()
  if (input.error) throw new AppError('validation_failed', 'Google sign-in was cancelled. You can try again from Global, Mail.')
  if (!input.code || !input.state) throw new AppError('validation_failed', 'That Google sign-in link is not valid. Start again from Global, Mail.')
  let key: Buffer
  try {
    key = secretKey()
  } catch {
    throw new AppError('not_set_up', 'SITEBUILDER_SECRET_KEY is not set on the server.')
  }
  const state = readState(input.state, key)
  const identity = findIdentity(installOf(ctx), state.userId)
  if (!identity || identity.status !== 'active' || !identity.platformOperator) {
    throw new AppError('forbidden', 'That Google sign-in is no longer valid.')
  }
  if (actor && actor.id !== identity.id) throw new AppError('forbidden', 'That Google sign-in was started by someone else.')
  consumeOAuthState(ctx, state.nonce, state.userId)
  const clientId = installGoogleClientId(ctx)
  const clientSecret = installGoogleClientSecret(ctx)
  if (!clientId || !clientSecret) throw new AppError('not_set_up', 'The Google OAuth client is not configured.')
  const http = mailHttp()
  const tokenRes = await http(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: input.code, client_id: clientId, client_secret: clientSecret, redirect_uri: installGoogleCallbackUrl(), grant_type: 'authorization_code' }).toString(),
  })
  if (tokenRes.status >= 400) throw new AppError('validation_failed', "Google didn't accept the sign-in. Start again from Global, Mail.")
  const tokenBody = (await tokenRes.json()) as { access_token?: string; refresh_token?: string; expires_in?: number }
  if (!tokenBody.access_token || !tokenBody.refresh_token) {
    throw new AppError('validation_failed', 'Google did not return a refresh token. Start again and allow offline access.')
  }
  const infoRes = await http(USERINFO_URL, { headers: { authorization: `Bearer ${tokenBody.access_token}` } })
  if (infoRes.status >= 400) throw new AppError('validation_failed', "We couldn't read the Google account email.")
  const email = ((await infoRes.json()) as { email?: string }).email?.trim().toLowerCase()
  if (!email) throw new AppError('validation_failed', "We couldn't read the Google account email.")
  assertWorkspaceAccount(email, installWorkspaceDomain(ctx), 'Global, Mail')
  const expiry = new Date(ctx.now().getTime() + Math.max(60, tokenBody.expires_in ?? 3600) * 1000).toISOString()
  writeSecret(ctx, SECRET_GMAIL, JSON.stringify({ refreshToken: tokenBody.refresh_token, accessToken: tokenBody.access_token, expiry, email } satisfies GmailTokens))
  putSetting(ctx, KEY_ACCOUNT, email)
  if (!setting(ctx, KEY_FROM)) putSetting(ctx, KEY_FROM, email)
  audit(ctx, { id: identity.id, role: 'none', isOperator: true }, 'mail.google_connected', { type: 'install', id: 'mail' }, { email })
  return { email }
}

export function disconnectInstallGoogle(ctx: ServiceCtx, actor: ActingAs): void {
  deleteInstallSecret(installOf(ctx), SECRET_GMAIL)
  putSetting(ctx, KEY_ACCOUNT, null)
  audit(ctx, actor, 'mail.google_disconnected', { type: 'install', id: 'mail' })
}

async function refreshInstallTokens(ctx: ServiceCtx, current: GmailTokens): Promise<GmailTokens> {
  const clientId = installGoogleClientId(ctx)
  const clientSecret = installGoogleClientSecret(ctx)
  if (!clientId || !clientSecret) throw new AppError('not_set_up', 'The Google OAuth client is not configured.')
  const http = mailHttp()
  const res = await http(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: current.refreshToken, client_id: clientId, client_secret: clientSecret }).toString(),
  })
  if (res.status >= 400) throw new AppError('not_set_up', 'The Google Workspace connection has expired. Reconnect it in Global, Mail.')
  const body = (await res.json()) as { access_token?: string; expires_in?: number; refresh_token?: string }
  if (!body.access_token) throw new AppError('not_set_up', 'The Google Workspace connection has expired. Reconnect it in Global, Mail.')
  const next: GmailTokens = {
    refreshToken: body.refresh_token || current.refreshToken,
    accessToken: body.access_token,
    expiry: new Date(ctx.now().getTime() + Math.max(60, body.expires_in ?? 3600) * 1000).toISOString(),
    email: current.email,
  }
  writeSecret(ctx, SECRET_GMAIL, JSON.stringify(next))
  return next
}

async function installAccessToken(ctx: ServiceCtx, current: GmailTokens): Promise<GmailTokens> {
  if (new Date(current.expiry).getTime() - 30_000 > ctx.now().getTime()) return current
  return refreshInstallTokens(ctx, current)
}

function isFromRefusal(error: unknown): boolean {
  return error instanceof AppError && error.code === 'invalid_state' && error.extra?.status === 400
}

function recordFromRefused(ctx: ServiceCtx): void {
  const settings = readSettings(findSiteSettings(ctx.db, ctx.siteId))
  if (settings.mail.fromRefused) return
  writeSiteSettings(ctx.db, ctx.siteId, { ...settings, mail: { ...settings.mail, fromRefused: true } } as Record<string, unknown>)
}

export function installGmailMailer(ctx: ServiceCtx): Mailer | null {
  try {
    secretKey()
  } catch {
    return null
  }
  if (!readInstallGmailTokens(ctx) || !installGoogleClientId(ctx) || !installGoogleClientSecret(ctx)) return null
  return {
    async send(message) {
      await sendInstallGmail(ctx, message)
    },
  }
}

async function sendInstallGmail(ctx: ServiceCtx, message: EmailMessage): Promise<void> {
  let tokens = readInstallGmailTokens(ctx)
  if (!tokens) throw new AppError('not_set_up', 'Google Workspace is not connected.')
  tokens = await installAccessToken(ctx, tokens)
  const from = message.from || installDefaultFrom(ctx) || tokens.email
  const raw = Buffer.from(rfc822({ ...message, from }), 'utf8').toString('base64url')
  const http = mailHttp()
  const sendOnce = (token: string) =>
    http(SEND_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ raw }),
    })
  let res = await sendOnce(tokens.accessToken)
  if (res.status === 401) {
    tokens = await refreshInstallTokens(ctx, tokens)
    res = await sendOnce(tokens.accessToken)
  }
  if (res.status >= 400) {
    const body = await res.text()
    throw new AppError('invalid_state', "Google couldn't send that email. Try again, or reconnect Google Workspace in Global, Mail.", undefined, { status: res.status, detail: body.slice(0, 300) })
  }
}

/** Site mailer wins. Otherwise the install mailer, with the from-address rule. */
export function fallbackInstallMailer(ctx: ServiceCtx, install: Mailer): Mailer {
  return {
    async send(message) {
      const site = readSettings(findSiteSettings(ctx.db, ctx.siteId)).mail
      const installFrom = installDefaultFrom(ctx)
      const siteFrom = site.from
      const intended = message.from || siteFrom || installFrom || undefined
      try {
        await install.send({ ...message, from: intended, replyTo: message.replyTo || setting(ctx, KEY_REPLY) || undefined })
      } catch (error) {
        if (siteFrom && intended === siteFrom && installFrom && siteFrom !== installFrom && isFromRefusal(error)) {
          recordFromRefused(ctx)
          await install.send({ ...message, from: installFrom, replyTo: siteFrom })
          return
        }
        throw error
      }
    },
  }
}

export function siteMailerLabel(ctx: ServiceCtx, siteConnected: boolean): string {
  if (siteConnected) return 'This site'
  const from = installDefaultFrom(ctx)
  if (from && isInstallGmailConnected(ctx)) return `The install mailer (from ${from})`
  return 'No mailer'
}

export async function sendInstallTestEmail(ctx: ServiceCtx, actor: ActingAs, to?: string) {
  refuseDemoMail()
  const mailer = installGmailMailer(ctx)
  if (!mailer) throw new AppError('not_set_up', 'Connect Google Workspace in Global, Mail before sending a test email.')
  const identity = findIdentity(installOf(ctx), actor.id)
  const address = (to ?? identity?.email ?? '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new AppError('validation_failed', 'Use a full email address.', [{ path: 'to', message: 'Not a valid email address.' }])
  await mailer.send({
    to: address,
    subject: 'Test email from the website builder',
    text: `Hello,\n\nThis is a test from the install mailer. If you received it, sending is working.\n\n${builderOrigin()}`,
  })
  return { sent: true, to: address }
}
