import { normaliseRules, type AgentRule } from '../../../shared/agent/rules'
import type { AgentTokenRow } from '../agent/token-store'
import { AppError, forbidden } from '../errors'
import { connectionExpiry } from './connection'

const DEFAULT_LIMITS = { readPerMinute: 120, writePerMinute: 30, publishPerHour: 10, publishPerDay: 30 }

export const APP_CONNECTION_MINT = 'An app connection cannot make or rotate tokens. Make one in Settings, Agents.'
export const APP_CONNECTION_WIDEN = 'An app connection cannot widen, extend or resume another token. Pause or narrow it, or change it in Settings, Agents.'

export function connectionFields(token: AgentTokenRow) {
  return { kind: token.kind ?? 'bearer', clientName: token.clientName ?? null, redirectHost: token.redirectHost ?? null }
}

export function youConnection(token: Pick<AgentTokenRow, 'kind' | 'clientName' | 'redirectHost'>) {
  return {
    connection: token.kind === 'oauth' ? 'oauth' as const : 'bearer' as const,
    app_name: token.clientName ?? null,
    app_redirect_host: token.redirectHost ?? null,
  }
}

/** An app connection follows the person, and it cannot be pushed past 30 days from consent. */
export function capOAuthUpdate(token: AgentTokenRow, patch: { siteIds?: unknown }, set: { expiresAt?: string | null }): void {
  if (token.kind !== 'oauth') return
  if (patch.siteIds !== undefined) throw new AppError('validation_failed', 'This connection follows the person\'s site access.', [{ path: 'siteIds', message: 'Leave the site list unset.' }])
  if (set.expiresAt === undefined) return
  const cap = connectionExpiry(new Date(token.createdAt))
  if (set.expiresAt === null || set.expiresAt > cap) throw new AppError('validation_failed', 'An app connection cannot last more than 30 days from when it was allowed.', [{ path: 'expiresAt', message: '30 days at most.' }])
}

/** An app connection cannot mint a bearer token that would survive Disconnect. */
export function refuseAppConnectionMint(caller: Pick<AgentTokenRow, 'kind'> | null | undefined): void {
  if (caller?.kind === 'oauth') throw forbidden(APP_CONNECTION_MINT)
}

export function appConnectionCannotMint(token: Pick<AgentTokenRow, 'kind'>): boolean {
  return token.kind === 'oauth'
}

/** Pausing and narrowing another token stay allowed. Widening, extending or resuming would leave access Disconnect cannot take back. */
export function refuseAppConnectionWiden(caller: Pick<AgentTokenRow, 'kind' | 'id'> | null | undefined, token: AgentTokenRow, set: Partial<AgentTokenRow>): void {
  if (caller?.kind !== 'oauth' || caller.id === token.id) return
  if (widensAccess(token, set)) throw forbidden(APP_CONNECTION_WIDEN)
}

function widensAccess(token: AgentTokenRow, set: Partial<AgentTokenRow>): boolean {
  if (set.access === 'draft' && token.access === 'read') return true
  if (set.status === 'active' && token.status === 'paused') return true
  if (set.expiresAt !== undefined && expiryWidened(token.expiresAt, set.expiresAt)) return true
  if (set.rules !== undefined && rulesWidened(token.rules, set.rules)) return true
  if (set.siteIds !== undefined && sitesWidened(token.siteIds, set.siteIds)) return true
  if (set.ipAllow !== undefined && addressesWidened(token.ipAllow, set.ipAllow)) return true
  if (set.limits !== undefined && limitsWidened(token.limits, set.limits)) return true
  return false
}

function expiryWidened(before: string | null, after: string | null): boolean {
  if (after === null) return before !== null
  if (before === null) return false
  return Date.parse(after) > Date.parse(before)
}

function ruleKey(rule: AgentRule): string {
  return JSON.stringify({ label: rule.label, actions: rule.actions, targets: rule.targets, result: rule.result })
}

function rulesWidened(before: unknown[], after: unknown[]): boolean {
  const a = normaliseRules(before)
  const b = normaliseRules(after)
  if (!a.ok || !b.ok) return true
  const kept = new Set(b.rules.map(ruleKey))
  return a.rules.some((rule) => !kept.has(ruleKey(rule)))
}

function sitesWidened(before: string[] | null, after: string[] | null): boolean {
  if (after === null) return before !== null
  if (before === null) return false
  return after.some((id) => !before.includes(id))
}

function addressesWidened(before: string[] | null, after: string[] | null): boolean {
  if (!after?.length) return !!before?.length
  if (!before?.length) return false
  return after.some((entry) => !before.includes(entry))
}

function limitsWidened(before: Record<string, number> | null, after: Record<string, number> | null): boolean {
  const current = { ...DEFAULT_LIMITS, ...(before ?? {}) }
  const next = { ...DEFAULT_LIMITS, ...(after ?? {}) }
  return (Object.keys(DEFAULT_LIMITS) as (keyof typeof DEFAULT_LIMITS)[]).some((key) => next[key] > current[key])
}
