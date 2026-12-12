// Snapshot capture/restore for update_token (ADR 0029).
// Restores name/access/rules/expiry/ip allow/limits/paused-or-active through updateAgentToken.
// Never un-revokes; refuses if the token was revoked or rotated (secret hash changed) since.
// Self-escalation is refused inside updateAgentToken (same gate as the live write); restore only
// sends fields that differ so no-op self fields are not treated as self-changes.
import { and, eq } from 'drizzle-orm'
import { agentTokens } from '../../db/schema'
import type { ServiceCtx } from '../context'
import { AppError, notFound } from '../errors'
import type { OperationUndo } from './undo'
import { updateAgentToken, type RateLimits, type TokenPatch } from './tokens'

type TokenSnap = {
  tokenId: string
  secretHash: string
  name: string
  access: 'read' | 'draft'
  rules: unknown[]
  expiresAt: string | null
  ipAllow: string[] | null
  limits: Record<string, number> | null
  status: 'active' | 'paused' | 'revoked'
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

export const updateTokenUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const tokenId = (input as { token_id: string }).token_id
    const row = ctx.db.select().from(agentTokens).where(and(eq(agentTokens.id, tokenId), eq(agentTokens.siteId, ctx.siteId))).get()
    if (!row) throw notFound('That token')
    return {
      tokenId: row.id,
      secretHash: row.secretHash,
      name: row.name,
      access: row.access,
      rules: Array.isArray(row.rules) ? row.rules : [],
      expiresAt: row.expiresAt,
      ipAllow: row.ipAllow ?? null,
      limits: row.limits ?? null,
      status: row.status,
    } satisfies TokenSnap
  },
  restore: (ctx, snap, actor) => {
    const s = snap as TokenSnap
    const row = ctx.db.select().from(agentTokens).where(and(eq(agentTokens.id, s.tokenId), eq(agentTokens.siteId, ctx.siteId))).get()
    if (!row) throw notFound('That token')
    if (row.status === 'revoked') {
      throw new AppError('conflict', 'Cannot undo this token update: the token was revoked since. Make a new token instead of un-revoking.', undefined, {
        conflicts: [s.tokenId],
      })
    }
    if (row.secretHash !== s.secretHash) {
      throw new AppError('conflict', 'Cannot undo this token update: the token was rotated since. Adjust the new secret’s settings directly.', undefined, {
        conflicts: [s.tokenId],
      })
    }
    // Never restore a revoked status (update_token cannot set revoked; revoke stays permanent).
    const status = s.status === 'paused' ? ('paused' as const) : ('active' as const)
    const patch: TokenPatch = {}
    if (s.name !== row.name) patch.name = s.name
    if (s.access !== row.access) patch.access = s.access
    if (!sameJson(s.rules, row.rules ?? [])) patch.rules = s.rules
    if ((s.expiresAt ?? null) !== (row.expiresAt ?? null)) patch.expiresAt = s.expiresAt
    if (!sameJson(s.ipAllow, row.ipAllow ?? null)) patch.ipAllow = s.ipAllow
    if (!sameJson(s.limits, row.limits ?? null)) patch.limits = (s.limits ?? undefined) as Partial<RateLimits> | undefined
    if (status !== row.status) patch.status = status
    if (Object.keys(patch).length === 0) return
    updateAgentToken(ctx, actor, s.tokenId, patch)
  },
}
