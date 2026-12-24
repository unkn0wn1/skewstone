// Finish a sign-in: the session cookie, the audit row, and last_login_at. Called only after the password and,
// when two-factor is on, the code. The password check itself does not record a sign-in.
import { setCookie, type H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { users } from '../db/schema'
import { createSession } from './auth'
import { maybeInstallOf } from './install-db'
import { audit } from './audit'
import { iso, type ServiceCtx } from './context'
import { AppError } from './errors'
import { accessOf } from './people-access'
import { checkInstallLogin, checkInstallLoginAsync } from './multisite/install-sessions'
import { principalOnSite } from './multisite/principal'
import { useMultisite } from './multisite/state'
import { checkLogin, checkLoginAsync } from './auth'
import { inRequiredDomain, REQUIRED_SSO_LOGIN, refusePasswordLogin } from './oidc/required'
import { SESSION_COOKIE, secureCookies } from '../utils/api'

export interface SignedInPerson {
  id: string
  name: string
  email: string
}

export function personName(ctx: ServiceCtx, id: string): string {
  const user = ctx.db.select({ name: users.name }).from(users).where(eq(users.id, id)).get()
  if (user) return user.name
  const install = useMultisite()?.install ?? maybeInstallOf(ctx)
  const row = install?.prepare('SELECT name FROM identities WHERE id = ?').get(id) as { name: string } | undefined
  if (!row) throw new AppError('unauthenticated', 'That sign-in expired. Enter your password again.')
  return row.name
}

/** In a required-SSO domain every failure reads the same, so the reply does not show which addresses are operators. */
export function passwordSignIn(ctx: ServiceCtx, email: string, password: string): SignedInPerson | null {
  const person = findPerson(ctx, email, password)
  refusePasswordLogin(ctx, email)
  if (!person && inRequiredDomain(ctx, email)) throw new AppError('unauthenticated', REQUIRED_SSO_LOGIN)
  return person
}

export async function passwordSignInAsync(ctx: ServiceCtx, email: string, password: string): Promise<SignedInPerson | null> {
  const person = await findPersonAsync(ctx, email, password)
  refusePasswordLogin(ctx, email)
  if (!person && inRequiredDomain(ctx, email)) throw new AppError('unauthenticated', REQUIRED_SSO_LOGIN)
  return person
}

export function findPerson(ctx: ServiceCtx, email: string, password: string): SignedInPerson | null {
  const install = useMultisite()?.install ?? maybeInstallOf(ctx)
  if (install) {
    const identity = checkInstallLogin(install, email, password)
    return identity ? { id: identity.id, name: identity.name, email: identity.email } : null
  }
  const user = checkLogin(ctx, email, password)
  return user ? { id: user.id, name: user.name, email: user.email } : null
}

export async function findPersonAsync(ctx: ServiceCtx, email: string, password: string): Promise<SignedInPerson | null> {
  const install = useMultisite()?.install ?? maybeInstallOf(ctx)
  if (install) {
    const identity = await checkInstallLoginAsync(install, email, password)
    return identity ? { id: identity.id, name: identity.name, email: identity.email } : null
  }
  const user = await checkLoginAsync(ctx, email, password)
  return user ? { id: user.id, name: user.name, email: user.email } : null
}

export interface SessionOpened {
  token: string
  expiresAt: string
  user: { id: string; name: string; email: string; role: string; isOperator: boolean }
}

/** Create the install session, last-sign-in time and audit row. Does not set the cookie. */
export function beginSession(ctx: ServiceCtx, person: SignedInPerson, detail: Record<string, unknown> = {}): SessionOpened {
  const ms = useMultisite()
  const install = ms?.install ?? maybeInstallOf(ctx)
  const detailJson = JSON.stringify(detail)
  if (ms && install) {
    const actor = principalOnSite(install, person.id, ctx.siteId)
    install.prepare('UPDATE identities SET last_login_at = ? WHERE id = ?').run(ctx.now().toISOString(), person.id)
    const { token, expiresAt } = createSession(ctx, person.id)
    install.prepare(`INSERT INTO audit_events (at, actor_identity_id, site_id, action, detail) VALUES (?, ?, ?, 'auth.login', ?)`).run(ctx.now().toISOString(), person.id, ctx.siteId, detailJson)
    if (actor) audit(ctx, actor, 'auth.login', undefined, Object.keys(detail).length ? detail : undefined)
    return { token, expiresAt, user: { id: person.id, name: person.name, email: person.email, role: actor?.role ?? 'none', isOperator: actor?.isOperator ?? false } }
  }
  if (install) {
    const row = install.prepare('SELECT status FROM identities WHERE id = ?').get(person.id) as { status: string } | undefined
    if (!row || row.status !== 'active') throw new AppError('unauthenticated', "That email and password don't match.")
    install.prepare('UPDATE identities SET last_login_at = ? WHERE id = ?').run(iso(ctx), person.id)
    install.prepare(`INSERT INTO audit_events (at, actor_identity_id, site_id, action, detail) VALUES (?, ?, ?, 'auth.login', ?)`).run(iso(ctx), person.id, ctx.siteId, detailJson)
  }
  const user = ctx.db.select({ status: users.status }).from(users).where(eq(users.id, person.id)).get()
  if (!install && (!user || user.status !== 'active')) throw new AppError('unauthenticated', "That email and password don't match.")
  const { token, expiresAt } = createSession(ctx, person.id)
  const access = accessOf(ctx, person.id) ?? { role: 'none' as const, isOperator: false }
  audit(ctx, { id: person.id, ...access }, 'auth.login', undefined, Object.keys(detail).length ? detail : undefined)
  return { token, expiresAt, user: { id: person.id, name: person.name, email: person.email, ...access } }
}

export function openSession(event: H3Event, ctx: ServiceCtx, person: SignedInPerson) {
  const opened = beginSession(ctx, person)
  setCookie(event, SESSION_COOKIE, opened.token, { httpOnly: true, secure: secureCookies(), sameSite: 'strict', path: '/', expires: new Date(opened.expiresAt) })
  return { user: opened.user }
}
