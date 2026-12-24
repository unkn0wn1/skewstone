// Whole-document save of the brand draft. The builder and a token send one schema.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { undoBrandDraft, writeBrandDraft } from '../../brand'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const replaceBrandInput = z
  .object({
    base_revision: z.number().int().min(0).meta({ description: 'The revision from get_brand. A save is refused when that copy is ahead of the server, or when someone else changed the draft since.' }),
    doc: z.record(z.string(), z.unknown()).meta({ description: 'The full brand document, with the same camelCase keys get_brand returned (schemaVersion, tokens, and so on).' }),
    reason,
  })
  .strict()

export type ReplaceBrandInput = z.infer<typeof replaceBrandInput>

export const replaceBrand = defineOperation<ReplaceBrandInput>()({
  name: 'replace_brand',
  effect: 'write',
  demo: 'allow',
  input: replaceBrandInput,
  right: { kind: 'ladder', action: 'brand.edit' },
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'brand.edited', targetType: 'brand' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ReplaceBrandInput) =>
    writeBrandDraft(ctx, principal.actor, input.base_revision, input.doc, { reason: input.reason }),
  undo: (ctx: ServiceCtx, principal: Principal, _input: ReplaceBrandInput) => undoBrandDraft(ctx, principal.actor),
})
