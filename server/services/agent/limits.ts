// Per-token rate limits and the automatic pause. Kept in SQLite so a restart does not reset them. See ADR 0018.
import { and, asc, count, eq, gte, lt } from 'drizzle-orm'
import { agentCalls, users } from '../../db/schema'
import { audit } from '../audit'
import { iso, type ServiceCtx } from '../context'
import { AppError } from '../errors'
import { notify, usersWithRoles } from '../notify'
import { effectiveLimits, type AgentTokenRow } from './tokens'
import { installOf } from '../install-db'
import { setToken } from './token-store'
import { queueWebhook } from './webhook'

export type CallKind = 'read' | 'write' | 'publish'

/** Three rule violations inside ten minutes pause the token. */
export const VIOLATION_LIMIT = 3
export const VIOLATION_WINDOW_MS = 10 * 60_000
const KEEP_MS = 2 * 24 * 3600_000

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

/** Count a call, or throw `rate_limited`. Publishes are checked before they happen and recorded when they do. */
export function takeCall(ctx: ServiceCtx, token: AgentTokenRow, kind: CallKind): void {
  const limits = effectiveLimits(token)
  if (kind === 'read') refuseIfOver(ctx, token.id, 'read', 60_000, limits.readPerMinute, `${limits.readPerMinute} reads a minute`)
  if (kind === 'write') refuseIfOver(ctx, token.id, 'write', 60_000, limits.writePerMinute, `${limits.writePerMinute} edits a minute`)
  if (kind === 'publish') {
    refuseIfOver(ctx, token.id, 'publish', 3600_000, limits.publishPerHour, `${limits.publishPerHour} publishes an hour`)
    refuseIfOver(ctx, token.id, 'publish', 24 * 3600_000, limits.publishPerDay, `${limits.publishPerDay} publishes a day`)
  }
  ctx.db.insert(agentCalls).values({ tokenId: token.id, kind, at: iso(ctx) }).run()
  if (kind === 'write') ctx.db.delete(agentCalls).where(and(eq(agentCalls.tokenId, token.id), lt(agentCalls.at, new Date(ctx.now().getTime() - KEEP_MS).toISOString()))).run()
}

/** Check a publish would be within limits, without counting it. */
export function assertCanPublish(ctx: ServiceCtx, token: AgentTokenRow): void {
  const limits = effectiveLimits(token)
  refuseIfOver(ctx, token.id, 'publish', 3600_000, limits.publishPerHour, `${limits.publishPerHour} publishes an hour`)
  refuseIfOver(ctx, token.id, 'publish', 24 * 3600_000, limits.publishPerDay, `${limits.publishPerDay} publishes a day`)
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
  return since(ctx, tokenId, 'publish', 3600_000)
}
