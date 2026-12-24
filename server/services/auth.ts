// Users, passwords and sessions. See docs/15-security.md#the-builder.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, scryptSync, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { promisify } from 'node:util'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { newId } from '../../shared/ids'
import type { Role } from '../../shared/roles'
import { secrets, users } from '../db/schema'
import { enqueueJob } from './jobs'
import { demoMode } from './demo-mode'
import { AppError } from './errors'
import { inTx, iso, type ServiceCtx } from './context'
import { installOf, maybeInstallOf } from './install-db'
import { checkInstallLogin, checkInstallLoginAsync, createInstallSession, installSessionIdentity, revokeInstallSession, revokeInstallSessionsFor } from './multisite/install-sessions'
import { writeAccess } from './people-access'
import { notifySessionsRevoked } from './multisite/principal'
import { refuseInvitePassword, refusePasswordResetToken, skipPasswordReset } from './oidc/required'

// Passwords: scrypt from Node's crypto, no native add-on.
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 }
const scryptAsync = promisify(scrypt) as (password: string | Buffer, salt: Buffer, keylen: number, options: ScryptOptions) => Promise<Buffer>
const COMMON = new Set(['password1234', '123456789012', 'qwertyuiop12', 'iloveyou1234', 'administrator', 'changeme1234', 'letmein12345', 'welcome12345'])

export const passwordSchema = z
  .string()
  .min(12, { message: 'Use at least 12 characters.' })
  .max(200)
  .refine((p) => !COMMON.has(p.toLowerCase()), { message: 'That password is too common. Pick another.' })

function formatScrypt(salt: Buffer, hash: Buffer): string {
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`
}

function parseScrypt(stored: string): { n: number; r: number; p: number; salt: Buffer; expected: Buffer } | null {
  const [scheme, n, r, p, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return null
  return { n: Number(n), r: Number(r), p: Number(p), salt: Buffer.from(saltB64, 'base64'), expected: Buffer.from(hashB64, 'base64') }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
  return formatScrypt(salt, hash)
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scryptAsync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
  return formatScrypt(salt, hash)
}

export function verifyPassword(password: string, stored: string): boolean {
  const parsed = parseScrypt(stored)
  if (!parsed) return false
  const actual = scryptSync(password, parsed.salt, parsed.expected.length, { N: parsed.n, r: parsed.r, p: parsed.p })
  return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected)
}

export async function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  const parsed = parseScrypt(stored)
  if (!parsed) return false
  const actual = await scryptAsync(password, parsed.salt, parsed.expected.length, { N: parsed.n, r: parsed.r, p: parsed.p })
  return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected)
}

const DUMMY_HASH = hashPassword('not-a-real-password-just-for-timing')

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

// Sessions
export const SESSION_IDLE_MS = 12 * 60 * 60_000
export const SESSION_MAX_MS = 14 * 24 * 60 * 60_000

export type User = typeof users.$inferSelect
/** A person just created: their row, and the access written for them in install.db. */
export type NewUser = User & { role: Role; isOperator: boolean }

export function createUser(
  ctx: ServiceCtx,
  input: { email: string; name: string; role: Role; isOperator?: boolean; password?: string; active?: boolean },
): { user: NewUser; inviteToken?: string } {
  const email = input.email.trim().toLowerCase()
  const existing = ctx.db.select().from(users).where(and(eq(users.siteId, ctx.siteId), eq(users.email, email))).get()
  if (existing) throw new AppError('validation_failed', 'Someone with that email is already a user.', [{ path: 'email', message: 'Already in use.' }])
  if (input.password !== undefined) {
    const check = passwordSchema.safeParse(input.password)
    if (!check.success) throw new AppError('validation_failed', check.error.issues[0]!.message, [{ path: 'password', message: check.error.issues[0]!.message }])
  }
  // install.db holds one identity per email across the install: a person who already has one elsewhere is added from there.
  const install = installOf(ctx)
  if (install.prepare('SELECT 1 FROM identities WHERE email = ?').get(email)) {
    throw new AppError('conflict', 'That email already belongs to someone on this install. Add them to the site from the Domains and Sites screens, or use another address.', [{ path: 'email', message: 'Already in use.' }])
  }
  const passwordHash = input.password ? hashPassword(input.password) : null
  const user: User = {
    id: newId('user', ctx.now().getTime()),
    siteId: ctx.siteId,
    email,
    name: input.name.trim(),
    // Active with no password: a headless account (an AI's owner) that can hold tokens at once and set a password later with Forgot password.
    status: input.password || input.active ? 'active' : 'invited',
    createdAt: iso(ctx),
  }
  const access = { role: input.role, isOperator: input.isOperator ?? false }
  ctx.db.insert(users).values(user).run()
  let inviteToken: string | undefined
  try {
    inviteToken = install.transaction(() => {
      // The password lives on the identity. The site row is the stub.
      install.prepare('INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, 0, ?, NULL)').run(user.id, email, user.name, passwordHash, user.status, user.createdAt)
      // Access lives in install.db.
      writeAccess(ctx, user.id, { ...access, status: user.status })
      return input.password || input.active ? undefined : createAuthToken(ctx, user.id, 'invite', 7 * 24 * 60 * 60_000)
    })()
  } catch (error) {
    // Compensating rollback so a failed install.db write leaves no orphaned site user row.
    try {
      ctx.db.delete(users).where(eq(users.id, user.id)).run()
    } catch {
      // Preserve the original failure.
    }
    throw error
  }
  return { user: { ...user, ...access }, inviteToken }
}

export function createAuthToken(ctx: ServiceCtx, userId: string, purpose: 'invite' | 'reset', ttlMs: number): string {
  const install = maybeInstallOf(ctx)
  if (!install) throw new AppError('not_set_up', 'This site has no install database. Open it with openSiteWithInstall.')
  const raw = randomBytes(32).toString('base64url')
  const id = sha256(raw)
  const createdAt = iso(ctx)
  const expiresAt = new Date(ctx.now().getTime() + ttlMs).toISOString()
  install.prepare('INSERT INTO auth_tokens (id, identity_id, site_id, purpose, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, ?, NULL)').run(id, userId, ctx.siteId, purpose, createdAt, expiresAt)
  return raw
}

interface InstallToken { purpose: string; expiresAt: string; usedAt: string | null; identityId: string }

function installAuthToken(ctx: ServiceCtx, raw: string): InstallToken | null {
  const install = maybeInstallOf(ctx)
  if (!install) return null
  const row = install.prepare('SELECT purpose, expires_at AS expiresAt, used_at AS usedAt, identity_id AS identityId FROM auth_tokens WHERE id = ?').get(sha256(raw)) as InstallToken | undefined
  return row ?? null
}

function assertTokenUsable(token: { purpose: string; expiresAt: string; usedAt: string | null }, purpose: 'invite' | 'reset', now: string): void {
  if (token.purpose !== purpose || token.usedAt || token.expiresAt < now) throw new AppError('validation_failed', LINK_GONE)
}

function stampTokenUsed(ctx: ServiceCtx, raw: string): void {
  const install = maybeInstallOf(ctx)
  if (!install) return
  const result = install.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').run(iso(ctx), sha256(raw))
  if (result.changes !== 1) throw new AppError('validation_failed', LINK_GONE)
}

export const LINK_GONE = 'This link has expired or was already used. Ask for a new one.'

/** Check an invite link without using it, so the page can say a dead link is dead before anyone fills in a form. */
export function checkInvite(ctx: ServiceCtx, raw: string): void {
  const installToken = installAuthToken(ctx, raw)
  if (!installToken) throw new AppError('validation_failed', LINK_GONE)
  assertTokenUsable(installToken, 'invite', iso(ctx))
}

function applyAcceptInvite(ctx: ServiceCtx, raw: string, name: string, hashed: string): User {
  const installToken = installAuthToken(ctx, raw)
  if (!installToken) throw new AppError('validation_failed', LINK_GONE)
  const trimmedName = name.trim()
  const install = maybeInstallOf(ctx)
  const run = () =>
    inTx(ctx, () => {
      assertTokenUsable(installToken, 'invite', iso(ctx))
      stampTokenUsed(ctx, raw)
      if (install) {
        install.prepare("UPDATE identities SET name = ?, password_hash = ?, status = 'active' WHERE id = ?").run(trimmedName, hashed, installToken.identityId)
        writeAccess(ctx, installToken.identityId, { status: 'active' })
      }
      ctx.db.update(users).set({ name: trimmedName, status: 'active' }).where(eq(users.id, installToken.identityId)).run()
      return ctx.db.select().from(users).where(eq(users.id, installToken.identityId)).get()!
    })
  return install ? install.transaction(run)() : run()
}

export function acceptInvite(ctx: ServiceCtx, raw: string, name: string, password: string): User {
  refuseInvitePassword(ctx, raw)
  const check = passwordSchema.safeParse(password)
  if (!check.success) throw new AppError('validation_failed', check.error.issues[0]!.message, [{ path: 'password', message: check.error.issues[0]!.message }])
  return applyAcceptInvite(ctx, raw, name, hashPassword(password))
}

export async function acceptInviteAsync(ctx: ServiceCtx, raw: string, name: string, password: string): Promise<User> {
  refuseInvitePassword(ctx, raw)
  const check = passwordSchema.safeParse(password)
  if (!check.success) throw new AppError('validation_failed', check.error.issues[0]!.message, [{ path: 'password', message: check.error.issues[0]!.message }])
  const hashed = await hashPasswordAsync(password)
  return applyAcceptInvite(ctx, raw, name, hashed)
}

/**
 * Ask for a reset link. Always behaves the same whether or not the account exists,
 * so it can't be used to find out who has an account. The email job mints the link.
 */
export function requestPasswordReset(ctx: ServiceCtx, email: string): void {
  if (skipPasswordReset(ctx, email)) return
  const user = ctx.db.select().from(users).where(and(eq(users.siteId, ctx.siteId), eq(users.email, email.trim().toLowerCase()))).get()
  if (user && user.status === 'active') enqueueJob(ctx, 'send_email', { kind: 'reset', userId: user.id })
}

function applyResetPassword(ctx: ServiceCtx, raw: string, hashed: string): void {
  const installToken = installAuthToken(ctx, raw)
  if (!installToken) throw new AppError('validation_failed', LINK_GONE)
  refusePasswordResetToken(ctx, installToken.identityId)
  const install = maybeInstallOf(ctx)
  const run = () => {
    assertTokenUsable(installToken, 'reset', iso(ctx))
    stampTokenUsed(ctx, raw)
    if (install) {
      install.prepare('UPDATE identities SET password_hash = ? WHERE id = ?').run(hashed, installToken.identityId)
      revokeInstallSessionsFor(install, installToken.identityId)
    }
  }
  if (install) install.transaction(run)()
  else inTx(ctx, run)
  notifySessionsRevoked(installToken.identityId)
}

export function resetPassword(ctx: ServiceCtx, raw: string, password: string): void {
  const check = passwordSchema.safeParse(password)
  if (!check.success) throw new AppError('validation_failed', check.error.issues[0]!.message, [{ path: 'password', message: check.error.issues[0]!.message }])
  applyResetPassword(ctx, raw, hashPassword(password))
}

export async function resetPasswordAsync(ctx: ServiceCtx, raw: string, password: string): Promise<void> {
  const check = passwordSchema.safeParse(password)
  if (!check.success) throw new AppError('validation_failed', check.error.issues[0]!.message, [{ path: 'password', message: check.error.issues[0]!.message }])
  const hashed = await hashPasswordAsync(password)
  applyResetPassword(ctx, raw, hashed)
}

/** Returns the user on success. Always does the same amount of hashing work. Does not record the sign-in. */
export function checkLogin(ctx: ServiceCtx, email: string, password: string): User | null {
  const install = maybeInstallOf(ctx)
  if (!install) {
    verifyPassword(password, DUMMY_HASH)
    return null
  }
  const identity = checkInstallLogin(install, email, password)
  if (!identity) return null
  return ctx.db.select().from(users).where(and(eq(users.siteId, ctx.siteId), eq(users.id, identity.id))).get() ?? null
}

/** Async version of checkLogin for live HTTP auth paths. */
export async function checkLoginAsync(ctx: ServiceCtx, email: string, password: string): Promise<User | null> {
  const install = maybeInstallOf(ctx)
  if (!install) {
    await verifyPasswordAsync(password, DUMMY_HASH)
    return null
  }
  const identity = await checkInstallLoginAsync(install, email, password)
  if (!identity) return null
  return ctx.db.select().from(users).where(and(eq(users.siteId, ctx.siteId), eq(users.id, identity.id))).get() ?? null
}

/** The install.db linked to this site, if it has one. Middleware uses this so it does not import the link map itself. */
export function sessionInstall(ctx: ServiceCtx) {
  return maybeInstallOf(ctx)
}

export function createSession(ctx: ServiceCtx, userId: string): { token: string; expiresAt: string } {
  const install = maybeInstallOf(ctx)
  if (!install) throw new AppError('not_set_up', 'This site has no install database. Open it with openSiteWithInstall.')
  return createInstallSession(install, userId, ctx.now())
}

export function getSessionUser(ctx: ServiceCtx, token: string | undefined): User | null {
  if (!token) return null
  const install = maybeInstallOf(ctx)
  if (!install) return null
  const identity = installSessionIdentity(install, token, ctx.now())
  if (!identity) return null
  return ctx.db.select().from(users).where(eq(users.id, identity.id)).get() ?? null
}

export function revokeSession(ctx: ServiceCtx, token: string) {
  const install = maybeInstallOf(ctx)
  if (install) revokeInstallSession(install, token)
}

export function revokeAllSessions(ctx: ServiceCtx, userId: string) {
  const install = maybeInstallOf(ctx)
  if (install) revokeInstallSessionsFor(install, userId)
  notifySessionsRevoked(userId)
}

// Secrets: AES-256-GCM with SITEBUILDER_SECRET_KEY (32 bytes, base64). See docs/15-security.md#secrets.

export function secretKeyFromEnv(value: string | undefined): Buffer {
  if (!value) throw new AppError('not_set_up', 'SITEBUILDER_SECRET_KEY is not set on the server.')
  const key = Buffer.from(value, 'base64')
  if (key.length !== 32) throw new AppError('not_set_up', 'SITEBUILDER_SECRET_KEY must be 32 bytes, base64 encoded.')
  return key
}

export function encryptSecret(key: Buffer, plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}

export function decryptSecret(key: Buffer, stored: string): string {
  const raw = Buffer.from(stored, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
  decipher.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
}

/** Secrets an admin or operator may write through PUT /settings/secrets/:name. */
export const USER_SECRET_NAMES = ['ai_api_key', 'cloudflare_token', 'google_oauth_client_secret'] as const
/** Refresh and access tokens, written only by the OAuth callbacks, never by the secrets API. */
export const INTERNAL_SECRET_NAMES = ['gmail_oauth', 'xai_oauth', 'agent_webhook'] as const
export const SECRET_NAMES = [...USER_SECRET_NAMES, ...INTERNAL_SECRET_NAMES] as const
export type SecretName = (typeof SECRET_NAMES)[number]

export function setSecret(ctx: ServiceCtx, key: Buffer, name: SecretName, value: string, userId: string) {
  if (demoMode()) throw new AppError('forbidden', 'The demo cannot change secrets.')
  const ciphertext = encryptSecret(key, value)
  const existing = ctx.db.select().from(secrets).where(and(eq(secrets.siteId, ctx.siteId), eq(secrets.name, name))).get()
  if (existing) ctx.db.update(secrets).set({ ciphertext, updatedBy: userId, updatedAt: iso(ctx) }).where(eq(secrets.id, existing.id)).run()
  else ctx.db.insert(secrets).values({ id: newId('secret', ctx.now().getTime()), siteId: ctx.siteId, name, ciphertext, updatedBy: userId, updatedAt: iso(ctx) }).run()
}

export function getSecret(ctx: ServiceCtx, key: Buffer, name: SecretName): string | null {
  const row = ctx.db.select().from(secrets).where(and(eq(secrets.siteId, ctx.siteId), eq(secrets.name, name))).get()
  return row ? decryptSecret(key, row.ciphertext) : null
}

export function deleteSecret(ctx: ServiceCtx, name: SecretName) {
  ctx.db.delete(secrets).where(and(eq(secrets.siteId, ctx.siteId), eq(secrets.name, name))).run()
}

export function hasSecret(ctx: ServiceCtx, name: SecretName): boolean {
  return !!ctx.db.select({ name: secrets.name }).from(secrets).where(and(eq(secrets.siteId, ctx.siteId), eq(secrets.name, name))).get()
}
