// One invite path. install.db holds the person, the membership, and the one-time token. The site sends the link when it
// has a mailer and returns the link when it does not. The person sets a password from that link.
import { randomBytes } from 'node:crypto'
import type Database from 'better-sqlite3'
import { can, NO_CONTENT_ROLE, type Role } from '../../../shared/roles'
import { newId } from '../../../shared/ids'
import { audit } from '../audit'
import { hashPassword, hashPasswordAsync, LINK_GONE, passwordSchema, sha256 } from '../auth'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'
import type { SitePool } from '../site-pool'
import { addMember, ensurePerson } from './sites'
import { inviteReplyShowsAccount } from '../policy/people-rules'
import { invitePasswordAllowed, refuseInvitePassword } from '../oidc/required'

export const SITE_INVITE_TTL_MS = 7 * 24 * 60 * 60_000

export interface SiteInviteResult {
  user: { id: string; email: string; name: string; role: Role; status: 'invited' | 'active' }
  /** True when the person already had an account and was only given a role here. */
  existing: boolean
  /** A one-time link token for a brand-new person (shown once to the admin who invited them). */
  inviteToken?: string
}

interface IdentityRow { id: string; email: string; name: string; status: 'invited' | 'active' | 'deactivated'; password_hash: string | null }

function operatorInvite(actor: ActingAs, input: { role: Role; isOperator?: boolean }): { operator: boolean; role: Exclude<Role, 'none'> | null } {
  const operator = input.isOperator === true
  if (operator && !can(actor, 'operator.manage')) throw forbidden('Only an operator can make someone an operator.')
  if (operator && input.role !== NO_CONTENT_ROLE) {
    throw new AppError('validation_failed', 'An operator has full access on every site, so a site role on them would be ignored. Invite them with the role none.', [{ path: 'role', message: 'Use none for an operator.' }])
  }
  if (input.role === NO_CONTENT_ROLE && !operator) throw new AppError('validation_failed', 'Pick a site role.', [{ path: 'role', message: 'Pick a site role.' }])
  return { operator, role: input.role === NO_CONTENT_ROLE ? null : input.role }
}

export function inviteToSite(install: Database.Database, pool: SitePool, ctx: ServiceCtx, actor: ActingAs, input: { email: string; name: string; role: Role; isOperator?: boolean; active?: boolean }): SiteInviteResult {
  const { operator, role } = operatorInvite(actor, input)
  const email = input.email.trim().toLowerCase()
  const now = ctx.now()
  const found = install.prepare('SELECT id, email, name, status, password_hash FROM identities WHERE email = ?').get(email) as IdentityRow | undefined
  const hidden = hiddenDeactivatedInvite(actor, found, email, input.name, role)
  if (hidden) return hidden
  refuseExistingMembership(install, found, ctx.siteId)
  const id = found?.id ?? newId('user', now.getTime())
  const inviteToken = writeSiteInvite(install, pool, ctx, actor, { found, id, email, name: input.name, active: input.active, operator, role, now })
  const status = found?.status === 'active' || (!found && input.active) ? 'active' : 'invited'
  audit(ctx, actor, !found && input.active ? 'user.created' : 'user.invited', { type: 'user', id }, { role: role ?? 'none', existing: !!found, status, operator })
  return { user: { id, email, name: found?.name ?? input.name.trim(), role: role ?? 'none', status }, existing: !!found, inviteToken }
}

function hiddenDeactivatedInvite(actor: ActingAs, found: IdentityRow | undefined, email: string, name: string, role: Exclude<Role, 'none'> | null): SiteInviteResult | null {
  if (found?.status !== 'deactivated') return null
  if (inviteReplyShowsAccount(actor)) throw new AppError('invalid_state', 'That person\'s account is deactivated. An operator can reactivate it.')
  // Same shape as a successful invite, so the reply cannot be used to discover the account.
  return { user: { id: found.id, email, name: name.trim(), role: role ?? 'none', status: 'invited' }, existing: false }
}

function refuseExistingMembership(install: Database.Database, found: IdentityRow | undefined, siteId: string): void {
  if (!found) return
  const already = install.prepare("SELECT role, status, disabled_at AS disabledAt, disabled_by AS disabledBy FROM memberships WHERE identity_id = ? AND site_id = ?").get(found.id, siteId) as { role: string; status: string; disabledAt: string | null; disabledBy: string | null } | undefined
  if (already?.status === 'active') throw new AppError('validation_failed', 'Someone with that email is already a user.', [{ path: 'email', message: 'Already in use.' }])
  if (already?.status === 'removed' && already.disabledAt) {
    throw new AppError('invalid_state', `This account was disabled on this site by ${already.disabledBy ?? 'an admin'} on ${already.disabledAt}. Pass override_site_disable: true to put it back.`)
  }
}

function projectInvitee(install: Database.Database, pool: SitePool, siteId: string, row: { found: IdentityRow | undefined; id: string; email: string; name: string; active?: boolean; now: Date }): void {
  const site = install.prepare('SELECT id, slug, storage_ref AS storageRef, status FROM sites WHERE id = ?').get(siteId) as { id: string; slug: string; storageRef: 'legacy' | 'v2'; status: string } | undefined
  if (!site || site.status === 'deleted' || site.status === 'archived') return
  const status = row.found?.status === 'active' || row.active ? 'active' : 'invited'
  ensurePerson(pool.get(site).ctx(() => row.now), { id: row.id, email: row.email, name: row.name.trim(), status })
}

function writeSiteInvite(install: Database.Database, pool: SitePool, ctx: ServiceCtx, actor: ActingAs, row: { found: IdentityRow | undefined; id: string; email: string; name: string; active?: boolean; operator: boolean; role: Exclude<Role, 'none'> | null; now: Date }): string | undefined {
  let inviteToken: string | undefined
  install.transaction(() => {
    if (!row.found && row.active) {
      install.prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, ?, NULL, 'active', 0, ?, NULL)").run(row.id, row.email, row.name.trim(), row.now.toISOString())
    } else if (!row.found) {
      install.prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, ?, NULL, 'invited', 0, ?, NULL)").run(row.id, row.email, row.name.trim(), row.now.toISOString())
      inviteToken = randomBytes(32).toString('base64url')
      install.prepare("INSERT INTO auth_tokens (id, identity_id, site_id, purpose, created_at, expires_at, used_at) VALUES (?, ?, ?, 'invite', ?, ?, NULL)").run(sha256(inviteToken), row.id, ctx.siteId, row.now.toISOString(), new Date(row.now.getTime() + SITE_INVITE_TTL_MS).toISOString())
    }
    if (row.operator) install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(row.id)
    // A site role writes a membership. An operator with no role still needs a stub, so the invite email can find them.
    if (row.role) addMember(install, pool, ctx.siteId, row.id, row.role, { invitedBy: actor.id, now: () => row.now })
    else projectInvitee(install, pool, ctx.siteId, row)
  })()
  return inviteToken
}

interface SiteInviteToken { id: string; identity_id: string; site_id: string; expires_at: string; used_at: string | null }

/** The install.db invite behind a link, with its person. Null when the link is not one of these; throws when it is one that no longer works. */
function usableSiteInvite(install: Database.Database, raw: string, now: Date): { token: SiteInviteToken; person: IdentityRow } | null {
  const token = install.prepare("SELECT id, identity_id, site_id, expires_at, used_at FROM auth_tokens WHERE id = ? AND purpose = 'invite'").get(sha256(raw)) as SiteInviteToken | undefined
  if (!token) return null
  if (token.used_at || token.expires_at < now.toISOString()) throw new AppError('validation_failed', LINK_GONE)
  const person = install.prepare('SELECT id, email, name, status, password_hash FROM identities WHERE id = ?').get(token.identity_id) as IdentityRow | undefined
  if (!person || person.status === 'deactivated') throw new AppError('validation_failed', LINK_GONE)
  return { token, person }
}

/** Check an install.db invite without using it. False if the link is not one of these; throws if it is one that is used, expired or void. */
export function checkSiteInvite(install: Database.Database, raw: string, now = new Date()): boolean {
  return usableSiteInvite(install, raw, now) !== null
}

export function inviteCheckPasswordAllowed(ctx: ServiceCtx, raw: string): boolean {
  return invitePasswordAllowed(ctx, raw)
}

function commitSiteInvite(install: Database.Database, token: SiteInviteToken, person: IdentityRow, name: string, hashed: string | null, now: Date): { id: string; name: string; email: string; siteSlug: string | null } {
  install.transaction(() => {
    const used = install.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').run(now.toISOString(), token.id)
    if (used.changes !== 1) throw new AppError('validation_failed', LINK_GONE)
    // Only an invited account takes a password here: an active one keeps its own (it already signs in elsewhere).
    if (person.status === 'invited' && hashed !== null) install.prepare("UPDATE identities SET name = ?, password_hash = ?, status = 'active' WHERE id = ?").run(name.trim(), hashed, person.id)
  })()
  const site = install.prepare('SELECT slug FROM sites WHERE id = ?').get(token.site_id) as { slug: string } | undefined
  return { id: person.id, name: person.status === 'invited' ? name.trim() : person.name, email: person.email, siteSlug: site?.slug ?? null }
}

/**
 * Accept an install.db invite: set the name and password, and switch the account on. Null if the token is not one of these.
 * `siteSlug` is the site the invite was for, so the page can send the person there after they sign in.
 */
export function acceptSiteInvite(install: Database.Database, raw: string, name: string, password: string, now = new Date(), ctx?: ServiceCtx): { id: string; name: string; email: string; siteSlug: string | null } | null {
  const found = usableSiteInvite(install, raw, now)
  if (!found) return null
  if (ctx) refuseInvitePassword(ctx, raw)
  const { token, person } = found
  const check = passwordSchema.safeParse(password)
  if (!check.success) throw new AppError('validation_failed', check.error.issues[0]!.message, [{ path: 'password', message: check.error.issues[0]!.message }])
  const hashed = person.status === 'invited' ? hashPassword(password) : null
  return commitSiteInvite(install, token, person, name, hashed, now)
}

export async function acceptSiteInviteAsync(install: Database.Database, raw: string, name: string, password: string, now = new Date(), ctx?: ServiceCtx): Promise<{ id: string; name: string; email: string; siteSlug: string | null } | null> {
  const found = usableSiteInvite(install, raw, now)
  if (!found) return null
  if (ctx) refuseInvitePassword(ctx, raw)
  const { token, person } = found
  const check = passwordSchema.safeParse(password)
  if (!check.success) throw new AppError('validation_failed', check.error.issues[0]!.message, [{ path: 'password', message: check.error.issues[0]!.message }])
  const hashed = person.status === 'invited' ? await hashPasswordAsync(password) : null
  return commitSiteInvite(install, token, person, name, hashed, now)
}
