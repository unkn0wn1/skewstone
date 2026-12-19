// Agent tokens: create, list, change, revoke, and sign in with one. The secret is shown once and stored only as a hash.
// A token acts as its owner, with the owner's full rights (minting included), and is never made wider than its maker. See ADR 0018.
// Tokens live in install.db with their owner (ADR 0031); token-store.ts reads and writes them. Each call is for the
// site in its URL, and the owner's membership there decides what it may do, as in the builder. A site list only narrows.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type Database from 'better-sqlite3'
import { AGENT_RULES_MAX_CHARS } from '../../../shared/agent/context-budget'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { normaliseRules, type AgentRule } from '../../../shared/agent/rules'
import { newId } from '../../../shared/ids'
import { actorOf, atLeast, can, effectiveRole } from '../../../shared/roles'
import { principalOnSite } from '../multisite/principal'
import { ensurePerson, sitesFor } from '../multisite/sites'
import { sites } from '../../db/schema'
import { audit } from '../audit'
import { cancelPendingForToken } from '../schedules/schedule'
import { sha256 } from '../auth'
import { iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError, forbidden, notFound } from '../errors'
import { readSettings } from '../../../shared/settings'
import { currentSandbox } from '../demo-sandbox'
import { DEMO_TOKEN_MAX_ACTIVE, clampDemoExpiry, clampDemoLimits } from '../demo-agent'
import { installOf, maybeInstallOf } from '../install-db'
import { tokenAffordances } from '../policy/affordances'
import { mayFindAnyToken } from '../policy/people-rules'
import { decideTokenExpiry } from './token-expiry'
import { ensureTokenStub, insertToken, listedOn, setToken, tokenByHash, tokenById, tokensOnSite, usableOn, type AgentTokenRow } from './token-store'
import { capOAuthUpdate, connectionFields, refuseAppConnectionMint, refuseAppConnectionWiden } from '../oauth/token-rules'
import { refuseAppConnections, resolveBearer } from '../oauth/access'

export type { AgentTokenRow }
export { TOKEN_DEFAULT_EXPIRY_DAYS } from './token-expiry'

export const TOKEN_PREFIX = 'sbt_'

import { DEFAULT_LIMITS, type RateLimits } from './token-limits'

export { DEFAULT_LIMITS, type RateLimits }

export const limitsSchema = z
  .object({
    readPerMinute: z.number().int().min(1).max(6000),
    writePerMinute: z.number().int().min(1).max(600),
    publishPerHour: z.number().int().min(1).max(600),
    publishPerDay: z.number().int().min(1).max(5000),
  })
  .partial()
  .strict()

export const tokenInputSchema = z
  .object({
    name: z.string().trim().min(1, { message: 'Give the token a name, for example "Claude Code, privacy policy".' }).max(80),
    access: z.enum(['read', 'draft']).default('draft'),
    rules: z.array(z.unknown()).max(50).default([]),
    expiresAt: z.iso.datetime().nullable().optional(),
    /** Days from now. null means it does not expire. Omit this and expiresAt for 90 days (decideTokenExpiry). */
    expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
    ipAllow: z.array(z.string().trim().min(1).max(64)).max(20).nullable().optional(),
    limits: limitsSchema.optional(),
    /** The person the token acts as (Kate's use case). Default: the admin making it. It can never do more than that person's role. */
    ownerUserId: z.string().trim().min(1).max(80).optional(),
    /** The sites it may be used on (ADR 0031). Null: every site its owner can open, now and later. It only narrows. */
    siteIds: z.array(z.string().trim().min(1).max(80)).min(1).max(50).nullable().optional(),
  })
  .strict()

export const tokenPatchSchema = z
  .object({
    name: z.string().trim().min(1, { message: 'Give the token a name, for example "Claude Code, privacy policy".' }).max(80).optional(),
    access: z.enum(['read', 'draft']).optional(),
    rules: z.array(z.unknown()).max(50).optional(),
    expiresAt: z.iso.datetime().nullable().optional(),
    expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
    ipAllow: z.array(z.string().trim().min(1).max(64)).max(20).nullable().optional(),
    limits: limitsSchema.optional(),
    siteIds: z.array(z.string().trim().min(1).max(80)).min(1).max(50).nullable().optional(),
    status: z.enum(['active', 'paused']).optional(),
  })
  .strict()

export type TokenInput = z.input<typeof tokenInputSchema>
export type TokenPatch = z.input<typeof tokenPatchSchema>

export function effectiveLimits(token: Pick<AgentTokenRow, 'limits'>): RateLimits {
  return { ...DEFAULT_LIMITS, ...(token.limits ?? {}) }
}

export function tokenRules(token: Pick<AgentTokenRow, 'rules'>): AgentRule[] {
  const r = normaliseRules(token.rules)
  return r.ok ? r.rules : []
}

/** What a person (or the AI) may see about a token. Never the hash. */
export function tokenSummary(token: AgentTokenRow, now: Date) {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    access: token.access,
    status: token.status,
    pausedReason: token.pausedReason,
    rules: tokenRules(token),
    limits: effectiveLimits(token),
    ipAllow: token.ipAllow ?? null,
    expiresAt: token.expiresAt,
    ownerUserId: token.ownerUserId,
    siteIds: token.siteIds,
    createdAt: token.createdAt,
    lastUsedAt: token.lastUsedAt,
    lastUsedIp: token.lastUsedIp,
    revokedAt: token.revokedAt,
    ...connectionFields(token),
  }
}

function requireManager(actor: ActingAs) {
  if (!can(actor, 'settings.manage')) throw forbidden('Only admins can manage agent tokens.')
}

/** Admins manage every token; a person (or their token) manages their own. */
export function requireTokenAdmin(actor: ActingAs, token: Pick<AgentTokenRow, 'ownerUserId'>) {
  if (can(actor, 'settings.manage')) return
  if (token.ownerUserId !== actor.id) throw forbidden('Only admins can manage other people\'s AI tokens.')
}

/** Fields that decide how much a token may do. A token may not change these on itself: its owner's deny rules and limits would mean nothing. */
const SELF_LOCKED = ['access', 'rules', 'expiresAt', 'expiresInDays', 'ipAllow', 'limits', 'siteIds'] as const

function checkIpList(list: string[] | null | undefined) {
  for (const entry of list ?? []) if (!parseIpEntry(entry)) throw new AppError('validation_failed', `"${entry}" is not an IP address or an IPv4 range like 203.0.113.0/24.`, [{ path: 'ipAllow', message: 'Not an IP address or range.' }])
}

function parseRules(raw: unknown[]): AgentRule[] {
  const r = normaliseRules(raw)
  if (!r.ok) throw new AppError('validation_failed', r.message, [{ path: 'rules', message: r.message }])
  // Every agent loads its rules (get_site), so they must fit the agent context budget (shared/agent/context-budget.ts).
  if (JSON.stringify(r.rules).length > AGENT_RULES_MAX_CHARS) {
    const message = `These rules are too long for an AI to load (over ${AGENT_RULES_MAX_CHARS.toLocaleString('en-GB')} characters). Use fewer rules, or shorter lists of addresses and domains.`
    throw new AppError('validation_failed', message, [{ path: 'rules', message }])
  }
  return r.rules
}

/**
 * The minting ceiling (Spencer, 7 Dec 2026). `ok` for yourself and for an equal role (`atLeast`). An operator sits
 * above every site role, so only an operator passes an operator. `reset_user_totp` uses the same comparison.
 */
export function roleCeiling(actor: ActingAs, target: Pick<ActingAs, 'id' | 'role' | 'isOperator'>): 'ok' | 'operator' | 'higher' {
  if (target.id === actor.id) return 'ok'
  if (target.isOperator && !actor.isOperator) return 'operator'
  if (!actor.isOperator && !atLeast(effectiveRole(actor), target.role)) return 'higher'
  return 'ok'
}

/**
 * May this actor hold a token that acts as `owner`? Never more than the actor's own rights: the owner's role must be at
 * most the actor's, and only an operator may mint for an operator. A token acts with its owner's full rights, so this
 * is the one escalation guard on minting (Spencer, 7 Dec 2026: tokens may mint tokens, never above themselves).
 */
export function requireCanActAs(ctx: ServiceCtx, actor: ActingAs, owner: { id: string }, siteId = ctx.siteId) {
  if (owner.id === actor.id) return
  const target = principalOnSite(installOf(ctx), owner.id, siteId)
  if (!target) throw new AppError('validation_failed', 'The token owner has no access to this site.', [{ path: 'ownerUserId', message: 'No access here.' }])
  const ceiling = roleCeiling(actor, target)
  if (ceiling === 'operator') throw forbidden('Only an operator can make or rotate a token that acts as an operator.')
  if (ceiling === 'higher') throw forbidden('You cannot make or rotate a token for someone with a higher role than yours.')
}

/** The token a call came through, when the actor is an agent. */
function callingToken(ctx: ServiceCtx, actor: ActingAs): AgentTokenRow | null {
  return actor.agent ? tokenById(installOf(ctx), actor.agent.tokenId) : null
}

interface IdentityRow { id: string; email: string; name: string; status: string; platform_operator: number }

function identityOf(install: Database.Database, id: string): IdentityRow | undefined {
  return install.prepare('SELECT id, email, name, status, platform_operator FROM identities WHERE id = ?').get(id) as IdentityRow | undefined
}

/** An operator's token follows that person when no list is named (ADR 0031), however it was made, changed or rotated. */
export function ownerIsOperator(install: Database.Database, ownerId: string): boolean {
  return identityOf(install, ownerId)?.platform_operator === 1
}

/** The sites a token can be used on now: its list, or the owner's sites as the builder's site switcher shows them. */
export function tokenReach(install: Database.Database, token: Pick<AgentTokenRow, 'ownerUserId' | 'siteIds'>): string[] {
  if (token.siteIds) return token.siteIds
  const owner = identityOf(install, token.ownerUserId)
  if (!owner || owner.status !== 'active') return []
  return sitesFor(install, owner.id, owner.platform_operator === 1).map((s) => s.id)
}

/** A site list for a token: no repeats, and each one a site its owner can open now. */
function checkSiteList(install: Database.Database, ownerId: string, list: string[]): string[] {
  const owner = identityOf(install, ownerId)
  const open = new Set(owner ? sitesFor(install, owner.id, owner.platform_operator === 1).map((s) => s.id) : [])
  const bad = list.find((id) => !open.has(id))
  if (bad) throw new AppError('validation_failed', `The token's owner cannot open the site ${bad}.`, [{ path: 'siteIds', message: 'Not one of the owner\'s sites.' }])
  return [...new Set(list)]
}

/** The caller's actor on another site of this install, keeping who it acts through. */
function actorOn(ctx: ServiceCtx, actor: ActingAs, siteId: string): ActingAs | null {
  if (siteId === ctx.siteId) return actor
  const there = principalOnSite(installOf(ctx), actor.id, siteId)
  return there ? { ...there, agent: actor.agent } : null
}

/**
 * Someone else's token is managed on every site it reaches: the caller must manage tokens on each, and, when it gives
 * the token a site or a new secret, may act as the owner there (requireCanActAs).
 */
export function requireOverReach(ctx: ServiceCtx, actor: ActingAs, ownerId: string, sites: string[], actAs: boolean) {
  for (const siteId of sites) {
    const there = actorOn(ctx, actor, siteId)
    if (!there || !can(there, 'settings.manage')) throw forbidden('That token can be used on a site where you cannot manage agent tokens.')
    if (actAs) requireCanActAs(ctx, there, { id: ownerId }, siteId)
  }
}

/** A token limited to some sites cannot make, change or rotate a token that reaches further, now or later (null). */
export function requireCallerCovers(ctx: ServiceCtx, actor: ActingAs, list: string[] | null) {
  const caller = callingToken(ctx, actor)
  if (!caller?.siteIds) return
  if (list === null || list.some((id) => !caller.siteIds!.includes(id))) {
    throw forbidden('This token is limited to some sites, so it cannot make, change or rotate a token that reaches other sites.')
  }
}

export function createAgentToken(ctx: ServiceCtx, actor: ActingAs, raw: TokenInput) {
  // A person may make tokens for themselves; admins make them for someone else. A minting token needs the same admin right.
  const forOther = typeof (raw as { ownerUserId?: unknown })?.ownerUserId === 'string' && (raw as { ownerUserId: string }).ownerUserId !== actor.id
  if (forOther || actor.agent) requireManager(actor)
  const parsed = tokenInputSchema.safeParse(raw)
  if (!parsed.success) throw new AppError('validation_failed', parsed.error.issues[0]?.message ?? 'Invalid token settings.', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })))
  const input = parsed.data
  let rules = parseRules(input.rules)
  checkIpList(input.ipAllow)
  const install = installOf(ctx)
  const ownerUserId = input.ownerUserId ?? actor.id
  const caller = callingToken(ctx, actor)
  refuseAppConnectionMint(caller)
  const owner = ownerUserId !== actor.id ? identityOf(install, ownerUserId) : undefined
  const ownerIsOperator = owner?.platform_operator === 1
  // A token for someone else is limited to this site: the maker sees the secret. An operator's token follows that
  // person instead. The builder has no install-wide screen, so the site you are standing on is not a choice, and
  // only an operator can mint for an operator. A named list still narrows. A token minting a token stays inside its own sites.
  let siteIds = input.siteIds !== undefined ? input.siteIds : ownerUserId !== actor.id && !ownerIsOperator ? [ctx.siteId] : (caller?.siteIds ?? null)
  if (ownerUserId !== actor.id) {
    if (!owner || owner.status !== 'active') throw new AppError('validation_failed', 'The token owner must be an active person.', [{ path: 'ownerUserId', message: 'Not an active person.' }])
    if (!siteIds && !ownerIsOperator) throw new AppError('validation_failed', 'A token made for someone else is limited to named sites. Leave the sites out for this site only.', [{ path: 'siteIds', message: 'Name the sites.' }])
  }
  if (siteIds) siteIds = checkSiteList(install, ownerUserId, siteIds)
  if (ownerUserId !== actor.id) {
    if (siteIds) requireOverReach(ctx, actor, ownerUserId, siteIds, true)
    else requireCanActAs(ctx, actor, { id: ownerUserId })
  }
  requireCallerCovers(ctx, actor, siteIds)
  // A minted token is never wider than the one that made it: same or narrower access, the caller's deny rules and
  // address list carried over, and it expires no later than the caller does.
  let ipAllowIn = input.ipAllow ?? null
  // One rule for every mint (GUI, REST, MCP, the CLI): omit the choice for 90 days, null to not expire.
  let { expiresAt } = decideTokenExpiry(ctx.now(), { expiresAt: input.expiresAt, expiresInDays: input.expiresInDays })
  if (caller) {
    if (caller.access === 'read' && input.access !== 'read') throw forbidden('A read-only token can only make read-only tokens.')
    const own = tokenRules(caller)
    if (own.length) rules = parseRules([...own, ...rules.filter((r) => !own.some((o) => o.id === r.id))])
    if (!ipAllowIn && caller.ipAllow?.length) ipAllowIn = caller.ipAllow
    if (caller.expiresAt && (!expiresAt || Date.parse(expiresAt) > Date.parse(caller.expiresAt))) expiresAt = caller.expiresAt
  }
  // Demo sandboxes (ADR 0023): the secret names its sandbox, and limits, expiry and count are capped.
  const sandbox = currentSandbox()
  let limits = input.limits ?? null
  if (sandbox) {
    const active = tokensOnSite(installOf(ctx), ctx.siteId).filter((t) => t.status === 'active').length
    if (active >= DEMO_TOKEN_MAX_ACTIVE) throw new AppError('validation_failed', `The demo allows ${DEMO_TOKEN_MAX_ACTIVE} active tokens. Revoke one first.`, [{ path: 'name', message: 'Too many tokens.' }])
    limits = clampDemoLimits(input.limits)
    expiresAt = clampDemoExpiry(expiresAt, ctx.now())
  }
  const secret = sandbox ? `${TOKEN_PREFIX}d${sandbox.id}_${randomBytes(32).toString('base64url')}` : `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
  const id = newId('agentToken', ctx.now().getTime())
  const row: AgentTokenRow = {
    id,
    ownerUserId,
    name: input.name,
    secretHash: sha256(secret),
    prefix: secret.slice(0, TOKEN_PREFIX.length + 4),
    access: input.access,
    rules,
    limits,
    ipAllow: ipAllowIn,
    siteIds,
    status: 'active',
    pausedReason: null,
    expiresAt,
    createdAt: iso(ctx),
    createdBy: actor.id,
    createdSiteId: ctx.siteId,
    lastUsedAt: null,
    lastUsedIp: null,
    revokedAt: null,
  }
  // The stub first: if install.db then refused the row, the stub is inert (it has no secret). Other sites get theirs
  // at the token's first call there.
  if (usableOn(row, ctx.siteId)) ensureTokenStub(ctx, row)
  insertToken(install, row)
  audit(ctx, actor, 'agent.token.created', { type: 'agent_token', id }, { name: input.name, access: input.access, rules: rules.length, ownerUserId, expiresAt, siteIds })
  return { token: tokenSummary(requireAgentToken(ctx, id), ctx.now()), secret }
}

/** A token listed on this site. Tokens of other sites are not found here. */
export function requireAgentToken(ctx: ServiceCtx, id: string): AgentTokenRow {
  const install = installOf(ctx)
  const row = tokenById(install, id)
  if (!row || !listedOn(install, id, ctx.siteId)) throw notFound('That token')
  return row
}

/** An operator finds a token by id. Anyone else still only sees tokens listed on the door site. The caller's pin still applies. */
export function requireManagedToken(ctx: ServiceCtx, actor: ActingAs, id: string): AgentTokenRow {
  if (!mayFindAnyToken(actor)) return requireAgentToken(ctx, id)
  const row = tokenById(installOf(ctx), id)
  if (!row) throw notFound('That token')
  requireCallerCovers(ctx, actor, row.siteIds)
  return row
}

export function listAgentTokens(ctx: ServiceCtx, actor: ActingAs) {
  requireManager(actor)
  const install = installOf(ctx)
  return tokensOnSite(install, ctx.siteId).map((t) => {
    const scope = tokenSiteScope(ctx, t)
    return {
      ...tokenSummary(t, ctx.now()),
      sites: scope.all_sites ? null : scope.sites,
      affordances: tokenAffordances(actor, { ownerUserId: t.ownerUserId, ownerIsOperator: ownerIsOperator(install, t.ownerUserId) }),
    }
  })
}

export function updateAgentToken(ctx: ServiceCtx, actor: ActingAs, id: string, raw: TokenPatch) {
  requireManager(actor)
  const parsed = tokenPatchSchema.safeParse(raw)
  if (!parsed.success) throw new AppError('validation_failed', parsed.error.issues[0]?.message ?? 'Invalid token settings.', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })))
  const patch = parsed.data
  const token = requireManagedToken(ctx, actor, id)
  if (token.status === 'revoked') throw new AppError('invalid_state', 'This token was revoked. Make a new one.')
  const install = installOf(ctx)
  const siteIds = patch.siteIds === undefined || patch.siteIds === null ? patch.siteIds : checkSiteList(install, token.ownerUserId, patch.siteIds)
  if (token.ownerUserId !== actor.id) {
    const follows = ownerIsOperator(install, token.ownerUserId)
    if (siteIds === null && !follows) throw new AppError('validation_failed', 'A token for someone else stays limited to named sites.', [{ path: 'siteIds', message: 'Name the sites.' }])
    const before = tokenReach(install, token)
    requireOverReach(ctx, actor, token.ownerUserId, before, false)
    if (siteIds) requireOverReach(ctx, actor, token.ownerUserId, siteIds.filter((s) => !before.includes(s)), true)
    else if (siteIds === null) requireCanActAs(ctx, actor, { id: token.ownerUserId })
  }
  requireCallerCovers(ctx, actor, token.siteIds)
  if (siteIds !== undefined) requireCallerCovers(ctx, actor, siteIds)
  // One gate for invoke and snapshot undo (actor.agent is set when a token calls either path).
  // Look at what the caller sent, not fields the caller left out.
  if (actor.agent?.tokenId === id) {
    const widened = SELF_LOCKED.filter((k) => (raw as Record<string, unknown>)[k] !== undefined)
    if (widened.length || (raw as Record<string, unknown>).status === 'active') {
      throw forbidden(`A token cannot change its own ${widened.join(', ') || 'status'}. Its owner's rules and limits are what narrow it, so only a person (or another token) can change them.`)
    }
  }
  const set: Partial<AgentTokenRow> = {}
  const sent = raw as Record<string, unknown>
  if (sent.name !== undefined) set.name = patch.name
  if (sent.access !== undefined) set.access = patch.access
  if (sent.rules !== undefined) set.rules = parseRules(patch.rules ?? [])
  const sandbox = currentSandbox()
  if (sent.expiresAt !== undefined || sent.expiresInDays !== undefined) {
    const choice: { expiresAt?: string | null; expiresInDays?: number | null } = {}
    if (sent.expiresAt !== undefined) choice.expiresAt = patch.expiresAt
    if (sent.expiresInDays !== undefined) choice.expiresInDays = patch.expiresInDays
    const decided = decideTokenExpiry(ctx.now(), choice).expiresAt
    set.expiresAt = sandbox ? clampDemoExpiry(decided, ctx.now()) : decided
  }
  if (sent.ipAllow !== undefined) {
    checkIpList(patch.ipAllow)
    set.ipAllow = patch.ipAllow
  }
  if (sent.limits !== undefined) set.limits = sandbox ? clampDemoLimits(patch.limits) : (patch.limits as Record<string, number>)
  if (sent.siteIds !== undefined) set.siteIds = siteIds
  capOAuthUpdate(token, { siteIds: sent.siteIds }, set)
  refuseAppConnectionWiden(callingToken(ctx, actor), token, { ...set, ...(typeof sent.status === 'string' ? { status: sent.status as AgentTokenRow['status'] } : {}) })
  if (sent.status !== undefined) {
    set.status = patch.status
    set.pausedReason = patch.status === 'paused' ? `Paused by an admin at ${iso(ctx)}.` : null
  }
  setToken(installOf(ctx), id, set)
  audit(ctx, actor, 'agent.token.updated', { type: 'agent_token', id }, { fields: Object.keys(patch) })
  return tokenSummary(requireManagedToken(ctx, actor, id), ctx.now())
}

export function revokeAgentToken(ctx: ServiceCtx, actor: ActingAs, id: string) {
  const token = requireManagedToken(ctx, actor, id)
  requireTokenAdmin(actor, token)
  // The owner may always revoke their own token.
  if (token.ownerUserId !== actor.id) {
    requireOverReach(ctx, actor, token.ownerUserId, tokenReach(installOf(ctx), token), false)
    requireCallerCovers(ctx, actor, token.siteIds)
  }
  if (token.status === 'revoked') return tokenSummary(token, ctx.now())
  // Schedules live in each site file and the token lives in install.db, so these are sequential transactions.
  // Fire time skips a revoked token that a site file did not hear about.
  cancelPendingForToken(ctx, id, actor)
  setToken(installOf(ctx), id, { status: 'revoked', revokedAt: iso(ctx) })
  audit(ctx, actor, 'agent.token.revoked', { type: 'agent_token', id }, { name: token.name })
  return tokenSummary(requireManagedToken(ctx, actor, id), ctx.now())
}

export function setAgentsPaused(ctx: ServiceCtx, actor: ActingAs, paused: boolean) {
  requireManager(actor)
  const row = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()
  const current = readSettings(row?.settings)
  ctx.db.update(sites).set({ settings: { ...(row?.settings ?? {}), agent: { ...current.agent, paused } } }).where(eq(sites.id, ctx.siteId)).run()
  audit(ctx, actor, paused ? 'agent.paused_all' : 'agent.resumed_all', { type: 'site', id: ctx.siteId })
  return { paused }
}

export function agentsPaused(ctx: ServiceCtx): boolean {
  return readSettings(ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()?.settings).agent.paused
}

// ---------------------------------------------------------------------------------------------------------------------
// Sign in with a token

interface IpEntry {
  exact?: string
  cidr?: { base: number; bits: number }
}

function ipv4ToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!m) return null
  const parts = m.slice(1).map(Number)
  if (parts.some((n) => n > 255)) return null
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0
}

function parseIpEntry(entry: string): IpEntry | null {
  const v = entry.trim().toLowerCase()
  const slash = v.indexOf('/')
  if (slash >= 0) {
    const base = ipv4ToInt(v.slice(0, slash))
    const bits = Number(v.slice(slash + 1))
    if (base === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return null
    return { cidr: { base, bits } }
  }
  if (ipv4ToInt(v) !== null || /^[0-9a-f:]+$/.test(v) && v.includes(':')) return { exact: v }
  return null
}

/** True if the address is on the list. An empty or missing list allows everything. IPv6 is matched exactly. */
export function ipAllowed(ip: string | null, list: string[] | null | undefined): boolean {
  if (!list?.length) return true
  if (!ip) return false
  const addr = ip.trim().toLowerCase().replace(/^::ffff:/, '')
  const asInt = ipv4ToInt(addr)
  return list.some((entry) => {
    const e = parseIpEntry(entry)
    if (!e) return false
    if (e.exact) return e.exact === addr
    if (asInt === null || !e.cidr) return false
    const mask = e.cidr.bits === 0 ? 0 : (~0 << (32 - e.cidr.bits)) >>> 0
    return (asInt & mask) === (e.cidr.base & mask)
  })
}

export type TokenSiteScope =
  | { all_sites: true }
  | { all_sites: false; sites: { id: string; slug: string; name: string }[] }

/** What the owner does when this token cannot use a site. A token never edits its own site list. */
export const TOKEN_SITE_SCOPE_FIX = 'The owner can add this site to the token in Settings → Agents, or mint a token for it.'

/** What `you.site_scope` tells an agent: every site the owner can open, or this token's list with names. */
export function tokenSiteScope(ctx: ServiceCtx, token: Pick<AgentTokenRow, 'siteIds'>): TokenSiteScope {
  if (token.siteIds === null) return { all_sites: true }
  const install = maybeInstallOf(ctx)
  const names = new Map<string, { slug: string; name: string }>()
  if (install && token.siteIds.length) {
    const rows = install.prepare(`SELECT id, slug, name FROM sites WHERE id IN (${token.siteIds.map(() => '?').join(',')})`).all(...token.siteIds) as { id: string; slug: string; name: string }[]
    for (const row of rows) names.set(row.id, { slug: row.slug, name: row.name })
  }
  return {
    all_sites: false,
    sites: token.siteIds.map((id) => {
      const row = names.get(id)
      return { id, slug: row?.slug ?? '', name: row?.name ?? '' }
    }),
  }
}

export interface SignedInAgent {
  token: AgentTokenRow
  actor: ActingAs
}

const INVALID = 'That token is not valid. It may be wrong, expired or revoked.'

/** Resolve a bearer secret to a token and the person it acts as. Throws a 401 or 403 AppError. */
export function authenticateAgent(ctx: ServiceCtx, secret: string | null, ip: string | null): SignedInAgent {
  const found = resolveBearer(ctx, secret, ctx.agentResource ?? null)
  const token = found.token
  const install = installOf(ctx)
  // Revoked and expired are the same refusal: one message, one 401. decideTokenExpiry is the expiry half.
  if (token.status === 'revoked' || decideTokenExpiry(ctx.now(), token.expiresAt).expired) throw new AppError('unauthenticated', INVALID)
  if (!ipAllowed(ip, token.ipAllow)) throw new AppError('forbidden', 'This token cannot be used from this address.')
  if (!usableOn(token, ctx.siteId)) throw new AppError('forbidden', `This token is limited to other sites. It cannot work here. ${TOKEN_SITE_SCOPE_FIX}`)
  if (agentsPaused(ctx)) throw new AppError('agent_paused', 'An admin has paused all agent access to this site.')
  if (token.status === 'paused') throw new AppError('agent_paused', token.pausedReason ?? 'This token is paused. Ask the site owner to resume it.')
  refuseAppConnections(ctx, token)
  const owner = identityOf(install, token.ownerUserId)
  if (!owner || owner.status !== 'active') throw new AppError('unauthenticated', INVALID)
  // The role on this site, exactly as a builder session gets it.
  const ownerActor = principalOnSite(install, owner.id, ctx.siteId)
  if (!ownerActor) throw new AppError('forbidden', 'The token\'s owner has no access to this site.')
  // The site file's people row and token stub, so its foreign keys hold. Site #1's people rows are the source install.db
  // mirrors from, so they are left alone (as api-auth does).
  const storage = (install.prepare('SELECT storage_ref FROM sites WHERE id = ?').get(ctx.siteId) as { storage_ref: string } | undefined)?.storage_ref
  if (storage === 'v2') ensurePerson(ctx, { id: owner.id, email: owner.email, name: owner.name, status: 'active' })
  ensureTokenStub(ctx, token)
  const last = token.lastUsedAt ? Date.parse(token.lastUsedAt) : 0
  if (ctx.now().getTime() - last > 60_000 || token.lastUsedIp !== ip) setToken(install, token.id, { lastUsedAt: iso(ctx), lastUsedIp: ip })
  return { token, actor: { ...ownerActor, agent: { tokenId: token.id, tokenName: token.name, ...(found.via ? { via: found.via } : {}) } } }
}
