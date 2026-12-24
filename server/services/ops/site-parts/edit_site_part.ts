// Whole-draft save of a menu, header, footer or banner. The builder and a token send one schema.
// The declared right is the content minimum. Policy raises it to sitePart.edit when the document changes the look.
import { z } from 'zod'
import { sitePartWriteNeedsDesign, validateSitePartDoc } from '../../../../shared/site-parts'
import { reason } from '../../agent/schemas'
import { findSitePart } from '../../../repos/site-parts'
import { readSitePartDoc, undoSitePartDraft, writeSitePartDraft } from '../../site-parts/draft'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

const replaceOp = z.object({
  op: z.literal('replace').meta({ description: 'Replace the whole draft. This is the only op.' }),
  doc: z.record(z.string(), z.unknown()).meta({ description: 'The full document, with the same camelCase keys get_site_part_doc returned (schemaVersion, and so on). On a header or footer, pluginId names a chrome plugin, or null for the built-in part.' }),
}).strict()

export const editSitePartInput = z.object({
  site_part_id: z.string().trim().min(1).max(80).meta({ description: 'The site part id from list_site_parts.', examples: ['sp_01K'] }),
  base_revision: z.number().int().min(0).meta({ description: 'The revision from get_site_part_doc. A save is refused if someone else changed it since.' }),
  ops: z.array(replaceOp).length(1).meta({ description: 'Exactly one replace of the whole draft.' }),
  reason,
}).strict()

export type EditSitePartInput = z.infer<typeof editSitePartInput>

export const editSitePart = defineOperation<EditSitePartInput>()({
  name: 'edit_site_part',
  effect: 'write',
  demo: 'allow',
  input: editSitePartInput,
  right: { kind: 'ladder', action: 'sitePart.content' },
  escalate: (ctx, input) => {
    if (!ctx) return null
    const part = findSitePart(ctx.db, ctx.siteId, input.site_part_id)
    if (!part) return null
    const valid = validateSitePartDoc(part.kind, input.ops[0]!.doc)
    if (!valid.ok) return null
    return sitePartWriteNeedsDesign(part.kind, readSitePartDoc(ctx, part), valid.doc) ? 'sitePart.edit' : null
  },
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'site_part.edited', targetType: 'site_part' },
  execute: (ctx: ServiceCtx, principal: Principal, input: EditSitePartInput) =>
    writeSitePartDraft(
      ctx,
      principal.actor,
      input.site_part_id,
      input.base_revision,
      input.ops[0]!.doc,
      { reason: input.reason },
    ),
  undo: (ctx: ServiceCtx, principal: Principal, input: EditSitePartInput) => undoSitePartDraft(ctx, principal.actor, input.site_part_id),
})
