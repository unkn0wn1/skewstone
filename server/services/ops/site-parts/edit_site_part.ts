// Whole-draft save of a menu, header, footer or banner. The builder and a token send one schema.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { undoSitePartDraft, writeSitePartDraft } from '../../site-parts/draft'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

const replaceOp = z.object({
  op: z.literal('replace'),
  doc: z.record(z.string(), z.unknown()),
}).strict()

export const editSitePartInput = z.object({
  site_part_id: z.string().trim().min(1).max(80),
  base_revision: z.number().int().min(0),
  ops: z.array(replaceOp).length(1),
  reason: reason.optional(),
}).strict()

export type EditSitePartInput = z.infer<typeof editSitePartInput>

export const editSitePart = defineOperation<EditSitePartInput>()({
  name: 'edit_site_part',
  input: editSitePartInput,
  right: { kind: 'ladder', action: 'sitePart.edit' },
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'site_part.edited', targetType: 'site_part' },
  execute: (ctx: ServiceCtx, principal: Principal, input: EditSitePartInput) =>
    writeSitePartDraft(
      ctx,
      principal.actor,
      input.site_part_id,
      input.base_revision,
      input.ops[0]!.doc,
      input.reason ? { reason: input.reason } : {},
    ),
  undo: (ctx: ServiceCtx, principal: Principal, input: EditSitePartInput) => undoSitePartDraft(ctx, principal.actor, input.site_part_id),
})
