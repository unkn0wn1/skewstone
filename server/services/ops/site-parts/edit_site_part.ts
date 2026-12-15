// Whole-draft save of a menu, header, footer or banner. The builder and a token send one schema.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { undoSitePartDraft, writeSitePartDraft } from '../../site-parts/draft'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

const replaceOp = z.object({
  op: z.literal('replace'),
  doc: z.record(z.string(), z.unknown()),
}).strict()

const sitePartId = z.string().trim().min(1).max(80)

const tokenInput = z.object({
  site_part_id: sitePartId,
  base_revision: z.number().int().min(0),
  ops: z.array(replaceOp).length(1),
  reason,
}).strict()

const guiInput = z.object({
  site_part_id: sitePartId,
  baseRevision: z.number().int().min(0),
  ops: z.array(replaceOp).length(1),
}).strict()

export type EditSitePartInput = { sitePartId: string; baseRevision: number; doc: Record<string, unknown> }

function toInput(sitePartId: string, baseRevision: number, doc: Record<string, unknown>): EditSitePartInput {
  return { sitePartId, baseRevision, doc }
}

export const editSitePartInput = z.union([tokenInput, guiInput]).transform((value) => {
  if ('base_revision' in value) return toInput(value.site_part_id, value.base_revision, value.ops[0]!.doc)
  return toInput(value.site_part_id, value.baseRevision, value.ops[0]!.doc)
})

export const editSitePart = defineOperation<EditSitePartInput>()({
  name: 'edit_site_part',
  input: editSitePartInput,
  right: { kind: 'ladder', action: 'sitePart.edit' },
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'site_part.edited', targetType: 'site_part' },
  execute: (ctx: ServiceCtx, principal: Principal, input: EditSitePartInput) =>
    writeSitePartDraft(ctx, principal.actor, input.sitePartId, input.baseRevision, input.doc),
  undo: (ctx: ServiceCtx, principal: Principal, input: EditSitePartInput) => undoSitePartDraft(ctx, principal.actor, input.sitePartId),
})
