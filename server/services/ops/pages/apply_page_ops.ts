// A batch of page draft operations. The builder sends one schema. GUI only (ADR 0033).
import { z } from 'zod'
import { opSchema } from '../../../../shared/ops'
import { reason } from '../../agent/schemas'
import { applyPageOps as writePageOps, undoPageOpsDraft } from '../../pages'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const applyPageOpsInput = z
  .object({
    page_id: z.string().trim().min(1).max(80).meta({ description: 'The page id from the builder URL.' }),
    base_revision: z.number().int().min(0).meta({ description: 'The revision the editor last saw. A save is refused if someone else changed the same fields since.' }),
    ops: z.array(opSchema).min(1).max(50).meta({ description: 'One to fifty page operations. Each operation keeps its own camelCase keys.' }),
    reason,
  })
  .strict()

export type ApplyPageOpsInput = z.infer<typeof applyPageOpsInput>

export const applyPageOps = defineOperation<ApplyPageOpsInput>()({
  name: 'apply_page_ops',
  effect: 'write',
  demo: 'allow',
  input: applyPageOpsInput,
  right: { kind: 'ladder', action: 'page.edit' },
  escalate: (_ctx, input) => (input.ops.some((op) => op.op === 'set_block_css') ? 'block.css' : null),
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'page.edited', targetType: 'page' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ApplyPageOpsInput) => writePageOps(ctx, principal.actor, input.page_id, input.base_revision, input.ops),
  undo: (ctx: ServiceCtx, principal: Principal, input: ApplyPageOpsInput) => undoPageOpsDraft(ctx, principal.actor, input.page_id, input.ops.length),
})
