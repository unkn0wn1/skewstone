// Undo one page draft op by id. Undoing an undo puts that change back. GUI only (ADR 0033).
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { undoOp, undoPageOpDraft } from '../../pages'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const undoPageOpInput = z
  .object({
    page_id: z.string().trim().min(1).max(80).meta({ description: 'The page id from the builder URL.' }),
    op_id: z.string().trim().min(1).max(64).meta({ description: 'The draft op to undo. An id from apply_page_ops, or from an earlier undo of one.' }),
    reason,
  })
  .strict()

export type UndoPageOpInput = z.infer<typeof undoPageOpInput>

export const undoPageOp = defineOperation<UndoPageOpInput>()({
  name: 'undo_page_op',
  effect: 'write',
  demo: 'allow',
  input: undoPageOpInput,
  right: { kind: 'ladder', action: 'page.edit' },
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'page.undo', targetType: 'page' },
  execute: (ctx: ServiceCtx, principal: Principal, input: UndoPageOpInput) => undoOp(ctx, principal.actor, input.page_id, input.op_id),
  undo: (ctx: ServiceCtx, principal: Principal, input: UndoPageOpInput) => undoPageOpDraft(ctx, principal.actor, input.page_id, input.op_id),
})
