// undo_page_op stays on the legacy GUI door (ADR 0033) until its reversibility is decided.
import { z } from 'zod'
import type { ServiceCtx } from '../context'
import { undoOp } from '../pages'
import type { Principal } from './principal'

export const undoPageOpInput = z
  .object({
    page_id: z.string().trim().min(1).max(80),
    opId: z.string().trim().min(1).max(64),
  })
  .strict()

export function guiUndoPageOp(ctx: ServiceCtx, principal: Principal, input: z.output<typeof undoPageOpInput>) {
  return undoOp(ctx, principal.actor, input.page_id, input.opId)
}
