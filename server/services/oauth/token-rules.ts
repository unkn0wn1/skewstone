import type { AgentTokenRow } from '../agent/token-store'
import { AppError } from '../errors'
import { connectionExpiry } from './connection'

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
