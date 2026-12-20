// Per-token rate limits and the automatic pause. Kept in SQLite so a restart does not reset them. See ADR 0018 and ADR 0054.
import { and, asc, count, eq, gte, lt } from 'drizzle-orm'
import { agentCalls, users } from '../../db/schema'
import { hasNotificationSince } from '../../repos/notifications'
import { audit } from '../audit'
import { iso, type ServiceCtx } from '../context'
import { AppError } from '../errors'
import { notify, usersWithRoles } from '../notify'
import { effectiveLimits, type AgentTokenRow } from './tokens'
import { installOf } from '../install-db'
import { setToken } from './token-store'
import { queueWebhook } from './webhook'
import { PUBLISH_HARD_CEILING_PER_HOUR } from './token-limits'

export type CallKind = 'read' | 'write' | 'publish'

/** Three rule violations inside ten minutes pause the token. */
export const VIOLATION_LIMIT = 3
export const VIOLATION_WINDOW_MS = 10 * 60_000
const KEEP_MS = 2 * 24 * 3600_000
const HOUR_MS = 3600_000

function since(ctx: ServiceCtx, tokenId: string, kind: CallKind | 'violation', windowMs: number): number {
  const from = new Date(ctx.now().getTime() - windowMs).toISOString()
  return ctx.db.select({ n: count() }).from(agentCalls).where(and(eq(agentCalls.tokenId, tokenId), eq(agentCalls.kind, kind), gte(agentCalls.at, from))).get()?.n ?? 0
}

/** Seconds until the oldest counted call leaves the window. At least 1, so a retry is never immediate. */
function waitSeconds(ctx: ServiceCtx, tokenId: string, kind: CallKind, windowMs: number): number {
  const from = new Date(ctx.now().getTime() - windowMs).toISOString()
  const oldest = ctx.db
    .select({ at: agentCalls.at })
    .from(agentCalls)
    .where(and(eq(agentCalls.tokenId, tokenId), eq(agentCalls.kind, kind), gte(agentCalls.at, from)))
    .orderBy(asc(agentCalls.at))
    .limit(1)
    .get()
  if (!oldest) return 1
  const ms = new Date(oldest.at).getTime() + windowMs - ctx.now().getTime()
  if (!Number.isFinite(ms)) return 1
  return Math.max(1, Math.ceil(ms / 1000))
}

function rateLimited(what: string, retryAfterSeconds: number): AppError {
  const unit = retryAfterSeconds === 1 ? 'second' : 'seconds'
  return new AppError('rate_limited', `This token has used up its ${what}. Wait ${retryAfterSeconds} ${unit} and try again, or ask the site owner to raise the limit.`, undefined, { retryAfterSeconds })
}

function refuseIfOver(ctx: ServiceCtx, tokenId: string, kind: CallKind, windowMs: number, limit: number, what: string): void {
  if (since(ctx, tokenId, kind, windowMs) >= limit) throw rateLimited(what, waitSeconds(ctx, tokenId, kind, windowMs))
}

function refusePublishCeiling(ctx: ServiceCtx, token: AgentTokenRow): void {
  if (since(ctx, token.id, 'publish', HOUR_MS) < PUBLISH_HARD_CEILING_PER_HOUR) return
  const wait = waitSeconds(ctx, token.id, 'publish', HOUR_MS)
  const unit = wait === 1 ? 'second' : 'seconds'
  throw new AppError(
    'rate_limited',
    `This token has published ${PUBLISH_HARD_CEILING_PER_HOUR} times in the last hour, which is the server ceiling. Wait ${wait} ${unit} and try again.`,
    undefined,
    { retryAfterSeconds: wait },
  )
}

function maybePublishVolumeAlert(ctx: ServiceCtx, token: AgentTokenRow): void {
  const limits = effectiveLimits(token)
  const n = since(ctx, token.id, 'publish', HOUR_MS)
  if (n <= limits.publishPerHour) return
  const from = new Date(ctx.now().getTime() - HOUR_MS).toISOString()
  if (hasNotificationSince(ctx.db, ctx.siteId, 'agent_publish_volume', token.id, from)) return
  const text = `The connection "${token.name}" published ${n} times in the last hour. Revoke it in Settings, Agents, Tokens if this is a runaway loop.`
  const owner = ctx.db.select({ id: users.id }).from(users).where(eq(users.id, token.ownerUserId)).get()
  notify(ctx, [...usersWithRoles(ctx, ['admin']), ...(owner ? [owner.id] : [])], 'agent_publish_volume', text, { type: 'agent_token', id: token.id })
  audit(ctx, 'system', 'agent.token.publish_volume', { type: 'agent_token', id: token.id }, { name: token.name, count: n, threshold: limits.publishPerHour })
  queueWebhook(ctx, 'publish_volume', () => ({ text, token: { id: token.id, name: token.name }, details: { count: n, threshold: limits.publishPerHour } }))
}

/** Count a call, or throw `rate_limited`. Publishes are checked against the server ceiling, then recorded. Volume above the token threshold raises one alert an hour. */
export function takeCall(ctx: ServiceCtx, token: AgentTokenRow, kind: CallKind): void {
  const limits = effectiveLimits(token)
  if (kind === 'read') refuseIfOver(ctx, token.id, 'read', 60_000, limits.readPerMinute, `${limits.readPerMinute} reads a minute`)
  if (kind === 'write') refuseIfOver(ctx, token.id, 'write', 60_000, limits.writePerMinute, `${limits.writePerMinute} edits a minute`)
  if (kind === 'publish') refusePublishCeiling(ctx, token)
  ctx.db.insert(agentCalls).values({ tokenId: token.id, kind, at: iso(ctx) }).run()
  if (kind === 'publish') maybePublishVolumeAlert(ctx, token)
  if (kind === 'write') ctx.db.delete(agentCalls).where(and(eq(agentCalls.tokenId, token.id), lt(agentCalls.at, new Date(ctx.now().getTime() - KEEP_MS).toISOString()))).run()
}

/** Check a publish would be within the server ceiling, without counting it. Never refuses for ordinary volume. */
export function assertCanPublish(ctx: ServiceCtx, token: AgentTokenRow): void {
  refusePublishCeiling(ctx, token)
}

/** Record a blocked attempt (a deny rule, no permission). Pauses the token on the third in ten minutes. */
export function recordViolation(ctx: ServiceCtx, token: AgentTokenRow): { paused: boolean } {
  ctx.db.insert(agentCalls).values({ tokenId: token.id, kind: 'violation', at: iso(ctx) }).run()
  if (since(ctx, token.id, 'violation', VIOLATION_WINDOW_MS) < VIOLATION_LIMIT) return { paused: false }
  const reason = `Paused automatically: ${VIOLATION_LIMIT} blocked attempts in ${VIOLATION_WINDOW_MS / 60_000} minutes (${iso(ctx)}). An admin can resume it.`
  setToken(installOf(ctx), token.id, { status: 'paused', pausedReason: reason })
  audit(ctx, 'system', 'agent.token.auto_paused', { type: 'agent_token', id: token.id }, { name: token.name })
  const owner = ctx.db.select({ id: users.id }).from(users).where(eq(users.id, token.ownerUserId)).get()
  notify(ctx, [...(owner ? [owner.id] : []), ...usersWithRoles(ctx, ['admin'])], 'agent_paused', `The agent token "${token.name}" was paused after repeated blocked attempts.`, { type: 'agent_token', id: token.id })
  queueWebhook(ctx, 'token_paused', () => ({ text: `The agent token "${token.name}" was paused after repeated blocked attempts.`, token: { id: token.id, name: token.name } }))
  return { paused: true }
}

/** Auto-publishes by this token in the last hour, for the maxPerHour rule limit. */
export function publishesLastHour(ctx: ServiceCtx, tokenId: string): number {
  return since(ctx, tokenId, 'publish', HOUR_MS)
}
