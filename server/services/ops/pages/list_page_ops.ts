// Draft op history for the page editor. GUI only (ADR 0033). Listing stores nothing.
import { z } from 'zod'
import { listOps } from '../../pages'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const listPageOpsInput = z
  .object({
    page_id: z.string().trim().min(1).max(80),
    since: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export type ListPageOpsInput = z.infer<typeof listPageOpsInput>

export const listPageOps = defineOperation<ListPageOpsInput>()({
  name: 'list_page_ops',
  effect: 'read',
  demo: 'allow',
  input: listPageOpsInput,
  right: { kind: 'ladder', action: 'page.read' },
  // listOps writes no audit row. The field is the registry's label for this read.
  audit: { action: 'page.ops_listed', targetType: 'page' },
  execute: (ctx: ServiceCtx, _principal: Principal, input: ListPageOpsInput) => ({ items: listOps(ctx, input.page_id, input.since) }),
})
