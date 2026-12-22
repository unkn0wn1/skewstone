// Raise form kind on a registered embed. Permission checks stay in policy.
import { raiseFormKind, resolveEmbed, type RaiseFormKind } from '../../shared/embeds'
import { findLiveEmbed, writeEmbedConfig } from '../repos/embeds'
import { audit } from './audit'
import type { ActingAs, ServiceCtx } from './context'
import { AppError, notFound } from './errors'

function stringConfig(config: Record<string, unknown>): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(config)) if (typeof value === 'string') next[key] = value
  return next
}

export function setRaiseFormKind(ctx: ServiceCtx, actor: ActingAs, embedId: string, kind: RaiseFormKind) {
  const row = findLiveEmbed(ctx.db, ctx.siteId, embedId)
  if (!row) throw notFound('Embed')
  if (row.provider !== 'virtuous_raise') {
    throw new AppError('validation_failed', 'Only a Virtuous Raise form has a donation or lead kind.', [{ path: 'kind', message: 'Only a Virtuous Raise form has a donation or lead kind.' }])
  }
  const resolved = resolveEmbed('virtuous_raise', { ...stringConfig(row.config), kind })
  if (!resolved.ok) throw new AppError('validation_failed', resolved.error, [{ path: resolved.path, message: resolved.error }])
  writeEmbedConfig(ctx.db, row.id, resolved.view.config)
  audit(ctx, actor, 'embed.updated', { type: 'embed', id: row.id }, { provider: row.provider, kind })
  return { id: row.id, kind: raiseFormKind(resolved.view.config) }
}
