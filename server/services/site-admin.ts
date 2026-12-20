// Admin reads and writes that used to live inside API route handlers. They live here so that the builder's routes, the
// builder assistant and the agent gateway all reach the same code and the same `can` check (ADR 0005, amended 2 Dec
// 2026: full equality of tools). Nothing here returns a secret: secrets are write-only.
import { accessOf } from './people-access'
import { totpEnabledFlag } from './two-factor'
import { useMultisite } from './multisite/state'
import { inviteToSite } from './multisite/invites'
import { and, desc, eq, sql } from 'drizzle-orm'
import { can, type Action } from '../../shared/roles'
import { auditEvents, notifications, users } from '../db/schema'
import { audit } from './audit'
import { secretKeyFromEnv, setSecret, USER_SECRET_NAMES } from './auth'
import { backupStatus, generateBackupKeySetting, readBackupSettings, requestBackup, requireBackupRight, saveBackupSettings } from './backup'
import { maybeInstallOf } from './install-db'
import { backupScope } from '../utils/backup-scope'
import { dirname } from 'node:path'
import type { ActingAs, ServiceCtx } from './context'
import { AppError, forbidden, notFound } from './errors'
import { getJob, enqueueJob } from './jobs'
import { resolveMailer } from './email'
import { inviteUser } from './users'
import type { Role } from '../../shared/roles'
import { inviteReplyShowsAccount, mayInviteOntoNamedSite } from './policy/people-rules'
import { mayReadJob } from './policy/jobs'
import { creatorsMergedInto } from '../repos/publish-jobs'
import { assertSiteInPin, tokenSitePin } from './token-pin'

export type UserSecretName = (typeof USER_SECRET_NAMES)[number]

/** The one permission check for admin reads and writes: the actor's own right, nothing AI-specific. */
export function requireRight(actor: ActingAs, action: Action): ActingAs {
  if (!can(actor, action)) throw forbidden()
  return actor
}

export function listUsers(ctx: ServiceCtx, actor: ActingAs) {
  requireRight(actor, 'users.manage')
  // Names and status come from the site's people. Role, operator flag, last sign-in and two-factor come from install.db.
  const rows = ctx.db
    .select({ id: users.id, email: users.email, name: users.name, status: users.status })
    .from(users)
    .where(eq(users.siteId, ctx.siteId))
    .all()
  const install = useMultisite()?.install ?? maybeInstallOf(ctx)
  const identityTotp = new Map<string, string | null>()
  const identityLastLogin = new Map<string, string | null>()
  if (install && rows.length) {
    const found = install.prepare(`SELECT id, totp, last_login_at AS lastLoginAt FROM identities WHERE id IN (${rows.map(() => '?').join(',')})`).all(...rows.map((r) => r.id)) as { id: string; totp: string | null; lastLoginAt: string | null }[]
    for (const row of found) {
      identityTotp.set(row.id, row.totp)
      identityLastLogin.set(row.id, row.lastLoginAt)
    }
  }
  return {
    items: rows.map((r) => ({
      ...r,
      lastLoginAt: identityLastLogin.get(r.id) ?? null,
      ...(accessOf(ctx, r.id) ?? { role: 'none' as const, isOperator: false }),
      totpEnabled: totpEnabledFlag(identityTotp.get(r.id) ?? null),
    })),
  }
}

/** The one-time link a brand-new person opens to choose a password. Empty origin when SITEBUILDER_ORIGIN is not set. */
function inviteLink(token: string | undefined): string | undefined {
  return token ? `${process.env.SITEBUILDER_ORIGIN ?? ''}/invite#token=${token}` : undefined
}

/**
 * Invite a person and queue their invite email. Only an operator may set the operator flag (the service says 403 otherwise).
 * When the install has no way to send mail, nothing is queued; the reply carries the link and `emailConfigured: false`
 * so the admin can pass the link on and is not told an email is on its way.
 */
function inviteCtx(ctx: ServiceCtx, actor: ActingAs, siteId?: string): ServiceCtx {
  if (!siteId || siteId === ctx.siteId) return ctx
  if (!mayInviteOntoNamedSite(actor)) throw forbidden('You can only invite people onto a site you administer.')
  const ms = useMultisite()
  const site = ms?.install.prepare('SELECT id, slug, storage_ref AS storageRef, status FROM sites WHERE id = ?').get(siteId) as
    | { id: string; slug: string; storageRef: 'legacy' | 'v2'; status: string }
    | undefined
  if (!ms || !site || site.status !== 'active') throw new AppError('not_found', 'That site was not found.')
  return ms.pool.get(site).ctx(ctx.now)
}

export function inviteAndNotify(ctx: ServiceCtx, actor: ActingAs, input: { email: string; name: string; role: Role; isOperator?: boolean; active?: boolean; site_id?: string }) {
  requireRight(actor, 'users.manage')
  const target = inviteCtx(ctx, actor, input.site_id)
  if (actor.agent?.tokenId) assertSiteInPin(tokenSitePin(ctx, { actor, via: 'mcp', tokenId: actor.agent.tokenId }), target.siteId)
  // One invite path. The token is in install.db. Mail goes out when this site has a mailer; otherwise the
  // caller gets the one-time link.
  const ms = useMultisite()
  if (ms) {
    const r = inviteToSite(ms.install, ms.pool, target, actor, input)
    const person = { id: r.user.id, email: r.user.email, name: r.user.name, role: r.user.role, status: r.user.status }
    const operator = inviteReplyShowsAccount(actor)
    const mailer = resolveMailer(target)
    if (input.active || r.existing || !r.inviteToken) {
      if (operator) return { user: person, existing: r.existing }
      if (!mailer) return { user: person, inviteUrl: null, emailConfigured: false as const }
      return { user: person }
    }
    if (!mailer) {
      const link = inviteLink(r.inviteToken)
      return operator
        ? { user: person, existing: false as const, inviteUrl: link, emailConfigured: false as const }
        : { user: person, inviteUrl: link, emailConfigured: false as const }
    }
    enqueueJob(target, 'send_email', { kind: 'invite', userId: person.id }, { createdBy: actor.id })
    return operator ? { user: person, existing: false as const } : { user: person }
  }
  const { user, inviteToken } = inviteUser(ctx, actor, input)
  const person = { id: user.id, email: user.email, name: user.name, role: user.role, status: user.status }
  if (input.active) return { user: person }
  if (!resolveMailer(ctx)) return { user: person, inviteUrl: inviteLink(inviteToken), emailConfigured: false as const }
  // No raw token in the job payload: the email job mints its own invite link when it sends.
  enqueueJob(ctx, 'send_email', { kind: 'invite', userId: user.id }, { createdBy: actor.id })
  return { user: person }
}

/** Store a secret. Write-only: the value is never returned, logged or audited, only the name. */
export function writeSecret(ctx: ServiceCtx, actor: ActingAs, name: string, value: string) {
  requireRight(actor, 'secrets.write')
  const parsed = USER_SECRET_NAMES.find((n) => n === name)
  if (!parsed) throw new AppError('not_found', "That setting wasn't found.")
  if (!value || value.length > 4000) throw new AppError('validation_failed', 'Give a value of 1 to 4000 characters.', [{ path: 'value', message: 'Empty or too long.' }])
  let key: Buffer
  try {
    key = secretKeyFromEnv(process.env.SITEBUILDER_SECRET_KEY)
  } catch {
    throw new AppError('not_set_up', 'SITEBUILDER_SECRET_KEY is not set on the server, so secrets cannot be stored yet.')
  }
  setSecret(ctx, key, parsed, value, actor.id)
  audit(ctx, actor, 'secret.updated', { type: 'secret', id: parsed })
  return { ok: true as const }
}

export interface AuditQuery {
  targetType?: string
  targetId?: string
  actorId?: string
  page: number
  pageSize: number
}

export function listAudit(ctx: ServiceCtx, actor: ActingAs, q: AuditQuery) {
  requireRight(actor, 'audit.read')
  const where = and(
    eq(auditEvents.siteId, ctx.siteId),
    q.targetType ? eq(auditEvents.targetType, q.targetType) : undefined,
    q.targetId ? eq(auditEvents.targetId, q.targetId) : undefined,
    q.actorId ? eq(auditEvents.actorId, q.actorId) : undefined,
  )
  const total = ctx.db.select({ n: sql<number>`count(*)` }).from(auditEvents).where(where).get()?.n ?? 0
  const items = ctx.db.select().from(auditEvents).where(where).orderBy(desc(auditEvents.at)).limit(q.pageSize).offset((q.page - 1) * q.pageSize).all()
  return { items, page: q.page, pageSize: q.pageSize, total }
}

/** Status only: payloads can hold internal details. Your own jobs, a merge of a job you started, or any job for operators and admins. */
export function jobStatus(ctx: ServiceCtx, actor: ActingAs, id: string) {
  const job = getJob(ctx, id)
  if (!job || !mayReadJob(actor, job.createdBy, creatorsMergedInto(ctx.db, ctx.siteId, id))) throw notFound('That job')
  return { id: job.id, kind: job.kind, state: job.state, attempts: job.attempts, lastError: job.lastError, runAt: job.runAt, finishedAt: job.finishedAt }
}

export function listNotificationsFor(ctx: ServiceCtx, actor: ActingAs) {
  return { items: ctx.db.select().from(notifications).where(and(eq(notifications.siteId, ctx.siteId), eq(notifications.userId, actor.id))).orderBy(desc(notifications.createdAt)).limit(50).all() }
}

// Backups are install-wide (ADR 0028): backups.manage is operator-only. Tokens act with their owner's rights.
function backupInstall(ctx: ServiceCtx, actor: ActingAs) {
  const scope = backupScope()
  requireBackupRight(ctx, actor)
  const install = scope?.install ?? maybeInstallOf(ctx)
  if (!install) throw new AppError('not_set_up', 'This builder has no install database yet.')
  return { install, scope }
}

export async function listBackups(ctx: ServiceCtx, actor: ActingAs) {
  const { install } = backupInstall(ctx, actor)
  return backupStatus(install)
}

export function startBackup(ctx: ServiceCtx, actor: ActingAs) {
  backupInstall(ctx, actor)
  const scope = backupScope()
  return requestBackup(ctx, actor)
}

/** Prior backup folder / encrypt flags for snapshot undo (ADR 0029). Rights checked on the write that records them. */
export function backupSettingsSnapshot(ctx: ServiceCtx): { dir: string | null; encrypt: boolean } {
  const scope = backupScope()
  const install = scope?.install ?? maybeInstallOf(ctx)
  if (!install) throw new AppError('not_set_up', 'This builder has no install database yet.')
  const s = readBackupSettings(install)
  return { dir: s.dir, encrypt: s.encrypt }
}

export function updateBackupSettings(ctx: ServiceCtx, actor: ActingAs, patch: { dir?: string | null; encrypt?: boolean }) {
  const { install, scope } = backupInstall(ctx, actor)
  const before = readBackupSettings(install)
  const root = scope?.dataRoot ?? dirname(install.name)
  const forbidden = [...new Set([root, dirname(install.name), ...(ctx.paths ? [ctx.paths.media, ctx.paths.root] : [])])]
  const after = saveBackupSettings(install, patch, { forbidden, now: ctx.now() })
  audit(ctx, actor, 'backup.settings_changed', { type: 'install', id: 'backups' }, { dir: [before.dir, after.dir], encrypt: [before.encrypt, after.encrypt] })
  return backupStatus(install)
}

/** Make the backup key. Returned once; the caller shows it and never stores it in the browser. */
export function createBackupKey(ctx: ServiceCtx, actor: ActingAs, opts: { replace?: boolean }) {
  const { install } = backupInstall(ctx, actor)
  let secretKey: Buffer
  try {
    secretKey = secretKeyFromEnv(process.env.SITEBUILDER_SECRET_KEY)
  } catch {
    throw new AppError('not_set_up', 'SITEBUILDER_SECRET_KEY is not set, so a backup key cannot be stored.')
  }
  const previous = readBackupSettings(install).keyFingerprint
  const made = generateBackupKeySetting(install, secretKey, { replace: opts.replace, now: ctx.now() })
  audit(ctx, actor, previous ? 'backup.key_replaced' : 'backup.key_created', { type: 'install', id: 'backups' }, { fingerprint: made.fingerprint, previous })
  return { key: made.key, fingerprint: made.fingerprint, replaced: previous }
}
