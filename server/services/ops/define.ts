// The shape of one operation. effect is the kind. Every field is required, so a missing one fails typecheck.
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

/** Public demo policy. A write must choose one; a read defaults to `'allow'`. */
export type DemoPolicy = 'allow' | { deny: string } | 'when_agent_door'

type Fields<I> = {
  name: string
  input: z.ZodType<I>
  right: Right
  audit: { action: string; targetType: string }
  /**
   * A token call also uses the publish budget: checked after authorise, counted only when the write succeeds.
   * Ordinary volume is not refused. A session call is not a token and is not counted.
   */
  publishBudget?: true
  execute: (ctx: ServiceCtx, principal: Principal, input: I) => unknown
  /**
   * A further right this input needs, after the declared one has passed.
   * Policy calls `can` on the result. Returning null leaves the declared right as the only check.
   * A missing context means the caller could not load a row; the operation then reports that itself.
   */
  escalate?: (ctx: ServiceCtx | undefined, input: I) => Action | null
}

/** A read has no reversibility and no undo. `?: never` makes declaring either a type error. */
export type ReadOperation<I = unknown> = Fields<I> & {
  effect: 'read'
  demo?: DemoPolicy
  reversibility?: never
  undo?: never
}

/**
 * A write names how it is reversed. Written as a union so `reversibility.kind` narrows `undo`.
 * That is the same shape as Fields & { effect: 'write' } & (the three variants).
 */
export type WriteOperation<I = unknown> =
  | (Fields<I> & {
      effect: 'write'
      demo: DemoPolicy
      reversibility: { kind: 'undo'; undo: 'draft' | 'snapshot' }
      undo: (ctx: ServiceCtx, principal: Principal, input: I) => unknown
    })
  | (Fields<I> & { effect: 'write'; demo: DemoPolicy; reversibility: { kind: 'soft_delete'; graceDays: 30 } })
  | (Fields<I> & { effect: 'write'; demo: DemoPolicy; reversibility: { kind: 'none'; reason: string } })

export type DefinedOperation<I = unknown> = ReadOperation<I> | WriteOperation<I>

/** Pin the input type, then check the object. A missing field fails typecheck and the undo stays on the value. */
export function defineOperation<I>() {
  return function define<const O extends DefinedOperation<I>>(op: O): O {
    return op
  }
}
