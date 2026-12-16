// GUI page OT writes still on the legacy door (surfaces: ['gui']). list_page_ops is a defined read.
import { opsRequestSchema } from '../../../shared/ops'
import { z } from 'zod'
import type { ServiceCtx } from '../context'
import { applyPageOps, undoOp } from '../pages'
import type { Principal } from './principal'

export const applyPageOpsInput = opsRequestSchema
  .extend({
    page_id: z.string().trim().min(1).max(80).meta({ description: 'The page id from the builder URL.' }),
  })
  .strict()

export const undoPageOpInput = z
  .object({
    page_id: z.string().trim().min(1).max(80),
    opId: z.string().trim().min(1).max(64),
  })
  .strict()

export function guiApplyPageOps(ctx: ServiceCtx, principal: Principal, input: z.output<typeof applyPageOpsInput>) {
  return applyPageOps(ctx, principal.actor, input.page_id, input.baseRevision, input.ops)
}

export function guiUndoPageOp(ctx: ServiceCtx, principal: Principal, input: z.output<typeof undoPageOpInput>) {
  return undoOp(ctx, principal.actor, input.page_id, input.opId)
}
