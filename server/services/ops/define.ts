// The shape of one operation. Every field is required, so a missing one fails typecheck.
import type { z } from 'zod'
import type { Action, Role } from '../../../shared/roles'
import type { ServiceCtx } from '../context'
import type { Principal } from '../agent/principal'

export type { ServiceCtx, Principal }

/** Closed list from ADR 0042. Policy reads these. An operation only declares them. */
export type TargetRule =
  | { kind: 'depends_on_input' }
  | { kind: 'role_ceiling'; max: Role }
  | { kind: 'not_self' }
  | { kind: 'operator_only' }
  | { kind: 'owner_or' }
  | { kind: 'token_reach' }
  | { kind: 'deny_scope' }
  | { kind: 'access_invariants' }

export type Right =
  | { kind: 'ladder'; action: Action; target?: readonly TargetRule[] }
  | { kind: 'self'; target?: readonly TargetRule[] }
  | { kind: 'public'; target?: readonly TargetRule[] }

type Fields<I> = {
  name: string
  input: z.ZodType<I>
  right: Right
  audit: { action: string; targetType: string }
  execute: (ctx: ServiceCtx, principal: Principal, input: I) => unknown
}

export type DefinedOperation<I = unknown> =
  | (Fields<I> & {
      reversibility: { kind: 'undo'; undo: 'draft' | 'snapshot' }
      undo: (ctx: ServiceCtx, principal: Principal, input: I) => unknown
    })
  | (Fields<I> & { reversibility: { kind: 'soft_delete'; graceDays: 30 } })
  | (Fields<I> & { reversibility: { kind: 'none'; reason: string } })

/** Pin the input type, then check the object. A missing field fails typecheck and the undo stays on the value. */
export function defineOperation<I>() {
  return function define<const O extends DefinedOperation<I>>(op: O): O {
    return op
  }
}
