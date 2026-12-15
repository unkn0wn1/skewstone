// The one decision for a registered operation. Refusal happens before any target lookup.
import { can, type Action } from '../../../shared/roles'
import type { Principal } from '../agent/principal'
import type { DefinedOperation, TargetRule } from '../ops/define'
import { AppError, forbidden } from '../errors'

export const SITE_PART_EDIT_REFUSAL = "You can't change the header, footer and menus."

function refusal(action: Action): string {
  if (action === 'sitePart.edit') return SITE_PART_EDIT_REFUSAL
  return "You don't have permission to do that."
}

function applyTarget(principal: Principal, rule: TargetRule): void {
  if (rule.kind === 'operator_only') {
    if (!principal.actor.isOperator) throw forbidden('Only an operator can do that.')
    return
  }
  throw new AppError('internal', `Target rule "${rule.kind}" is not implemented yet.`)
}

export function authorise<I>(principal: Principal, op: DefinedOperation<I>, input: I): void {
  void input
  if (op.right.kind === 'public') return
  if (op.right.kind === 'self') throw new AppError('internal', 'The self right is not implemented yet.')
  if (!can(principal.actor, op.right.action)) throw forbidden(refusal(op.right.action))
  for (const rule of op.right.target ?? []) applyTarget(principal, rule)
}

export function allows(principal: Principal, op: DefinedOperation<unknown>): boolean {
  try {
    authorise(principal, op, undefined)
    return true
  } catch (error) {
    if (error instanceof AppError && error.code === 'forbidden') return false
    throw error
  }
}
