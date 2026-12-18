import { newId } from '../../shared/ids'
import { auditEvents } from '../db/schema'
import { iso, type ActingAs, type ServiceCtx } from './context'

export function audit(
  ctx: ServiceCtx,
  actor: ActingAs | 'system',
  action: string,
  target?: { type: string; id: string },
  details?: Record<string, unknown>,
) {
  ctx.db
    .insert(auditEvents)
    .values({
      id: newId('audit', ctx.now().getTime()),
      siteId: ctx.siteId,
      at: iso(ctx),
      actorType: actor === 'system' ? 'system' : actor.agent ? 'agent' : actor.aiSessionId ? 'ai' : 'user',
      actorId: actor === 'system' ? null : actor.id,
      aiSessionId: actor === 'system' ? null : (actor.aiSessionId ?? null),
      action,
      targetType: target?.type ?? null,
      targetId: target?.id ?? null,
      // For an agent, the token goes in the details (the actor is the person who owns the token).
      details: auditDetails(actor, details),
    })
    .run()
}

/**
 * An operator acts with full access on any site (ADR 0007), so every event they cause is marked `operator: true`.
 * For an agent the token goes in the details too (the actor is the person who owns the token).
 */
function auditDetails(actor: ActingAs | 'system', details?: Record<string, unknown>): Record<string, unknown> | null {
  if (actor === 'system') return details ?? null
  const extra: Record<string, unknown> = {}
  if (actor.isOperator) extra.operator = true
  if (actor.agent) extra.agent = { tokenId: actor.agent.tokenId, tokenName: actor.agent.tokenName }
  if (actor.agent?.via === 'oauth') extra.via = 'oauth'
  const merged = Object.keys(extra).length ? { ...details, ...extra } : (details ?? null)
  return merged ? scrubSecrets(merged) as Record<string, unknown> : null
}

const SECRET_KEY = new Set(['password', 'secret', 'hash', 'totp', 'token', 'prefix', 'invite', 'reset'])
const SECRET_TEXT = /sbt_[A-Za-z0-9_-]+|sbo_[A-Za-z0-9_-]+|sbr_[A-Za-z0-9_-]+|sbc_[A-Za-z0-9_-]+/g

function scrubSecrets(value: unknown, key?: string): unknown {
  if (typeof value === 'string' && key && SECRET_KEY.has(key)) return '[redacted]'
  if (typeof value === 'string') return value.replace(SECRET_TEXT, '[redacted]')
  if (Array.isArray(value)) return value.map((item) => scrubSecrets(item))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [name, item] of Object.entries(value)) out[name] = scrubSecrets(item, name)
    return out
  }
  return value
}
