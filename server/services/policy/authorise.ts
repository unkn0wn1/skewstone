// The one decision for a registered operation. Refusal happens before any target lookup.
import { can, type Action } from '../../../shared/roles'
import type { Principal } from '../agent/principal'
import type { ServiceCtx } from '../context'
import type { DefinedOperation, TargetRule } from '../ops/define'
import { AppError, forbidden } from '../errors'
import { applyAccessInvariants, applyNotSelf, applyRoleCeiling } from './people-rules'

export const SITE_PART_CONTENT_REFUSAL = "You can't change menu items, the banner or the footer."
export const SITE_PART_EDIT_REFUSAL = "You can't change the header, footer and menus."
export const BRAND_EDIT_REFUSAL = "You can't change the brand and design."
export const BLOCK_CSS_REFUSAL = "You can't change a section's CSS."

function refusal(action: Action): string {
  if (action === 'sitePart.content') return SITE_PART_CONTENT_REFUSAL
  if (action === 'sitePart.edit') return SITE_PART_EDIT_REFUSAL
  if (action === 'brand.edit') return BRAND_EDIT_REFUSAL
  if (action === 'block.css') return BLOCK_CSS_REFUSAL
  return "You don't have permission to do that."
}

function applyTarget<I>(principal: Principal, rule: TargetRule, op: DefinedOperation<I>, input: I, ctx?: ServiceCtx): void {
  if (rule.kind === 'operator_only') {
    if (!principal.actor.isOperator) throw forbidden('Only an operator can do that.')
    return
  }
  const body = (input ?? {}) as Record<string, unknown>
  if (rule.kind === 'not_self') {
    applyNotSelf(principal, body)
    return
  }
  if (rule.kind === 'role_ceiling') {
    applyRoleCeiling(principal, body)
    return
  }
  if (rule.kind === 'access_invariants') {
    applyAccessInvariants(principal, op.name, body, ctx)
    return
  }
  throw new AppError('internal', `Target rule "${rule.kind}" is not implemented yet.`)
}

export function authorise<I>(principal: Principal, op: DefinedOperation<I>, input: I, ctx?: ServiceCtx): void {
  if (op.right.kind === 'public') return
  if (op.right.kind === 'self') throw new AppError('internal', 'The self right is not implemented yet.')
  // operator_only first: a site admin fails system.read too, and the screen quotes this sentence.
  for (const rule of op.right.target ?? []) {
    if (rule.kind === 'operator_only') applyTarget(principal, rule, op, input, ctx)
  }
  if (!can(principal.actor, op.right.action)) throw forbidden(refusal(op.right.action))
  const extra = op.escalate?.(ctx, input)
  if (extra && extra !== op.right.action && !can(principal.actor, extra)) throw forbidden(refusal(extra))
  for (const rule of op.right.target ?? []) {
    if (rule.kind !== 'operator_only') applyTarget(principal, rule, op, input, ctx)
  }
}
