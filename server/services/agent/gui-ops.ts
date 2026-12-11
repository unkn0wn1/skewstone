// GUI page OT ops as registry handlers (surfaces: ['gui']). Same applyPageOps / undoOp / listOps
// the routes called directly before PR6 — rights via principal.actor only.
import { opsRequestSchema } from '../../../shared/ops'
import { can } from '../../../shared/roles'
import { z } from 'zod'
import type { ServiceCtx } from '../context'
import { forbidden } from '../errors'
import { applyPageOps, listOps, undoOp } from '../pages'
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

export const listPageOpsInput = z
  .object({
    page_id: z.string().trim().min(1).max(80),
    since: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export function guiApplyPageOps(ctx: ServiceCtx, principal: Principal, input: z.output<typeof applyPageOpsInput>) {
  return applyPageOps(ctx, principal.actor, input.page_id, input.baseRevision, input.ops)
}

export function guiUndoPageOp(ctx: ServiceCtx, principal: Principal, input: z.output<typeof undoPageOpInput>) {
  return undoOp(ctx, principal.actor, input.page_id, input.opId)
}

export function guiListPageOps(ctx: ServiceCtx, principal: Principal, input: z.output<typeof listPageOpsInput>) {
  if (!can(principal.actor, 'page.read')) throw forbidden()
  return { items: listOps(ctx, input.page_id, input.since) }
}
