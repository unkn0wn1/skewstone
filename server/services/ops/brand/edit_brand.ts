// Merge set and unset over the brand draft. A token and a session send one schema.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { getBrand, undoBrandDraft, writeBrandDraft } from '../../brand'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const editBrandInput = z
  .object({
    set: z.record(z.string(), z.unknown()).optional().meta({ description: 'Brand fields to set, merged over the current draft at the top level (for example { "customCss": "..." }, { "tokens": {...} } or { "shape": { "corners": "round" } }). Read get_brand first. shape replaces the whole object: a field you leave out uses today\'s value.' }),
    unset: z.array(z.string().max(40)).max(20).optional().meta({ description: 'Top-level brand fields to remove (for example "customCss" to clear site-wide CSS, or "shape" to restore today\'s radii, shadow, spacing and type).' }),
    reason,
  })
  .strict()

export type EditBrandInput = z.infer<typeof editBrandInput>

const NEXT = 'This is a DRAFT. Call publish_brand to put it live.'

function merged(current: Record<string, unknown>, set?: Record<string, unknown>, unset?: string[]): Record<string, unknown> {
  const next: Record<string, unknown> = { ...current, ...(set ?? {}) }
  for (const key of unset ?? []) delete next[key]
  return next
}

export const editBrand = defineOperation<EditBrandInput>()({
  name: 'edit_brand',
  effect: 'write',
  demo: 'allow',
  input: editBrandInput,
  right: { kind: 'ladder', action: 'brand.edit' },
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'brand.edited', targetType: 'brand' },
  execute: (ctx: ServiceCtx, principal: Principal, input: EditBrandInput) => {
    const current = getBrand(ctx)
    const saved = writeBrandDraft(ctx, principal.actor, current.revision, merged(current.doc as unknown as Record<string, unknown>, input.set, input.unset), { reason: input.reason })
    return { revision: saved.revision, doc: saved.doc, warnings: saved.warnings, reviewWithdrawn: saved.reviewWithdrawn, next_steps: NEXT }
  },
  undo: (ctx: ServiceCtx, principal: Principal, _input: EditBrandInput) => undoBrandDraft(ctx, principal.actor),
})
