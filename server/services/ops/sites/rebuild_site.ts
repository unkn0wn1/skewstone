// Re-render the live site from its live versions. Drafts, approvals and content stay as they are.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { queueRequestedRebuild } from '../../publish'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const rebuildSiteInput = z.object({ reason }).strict()

export type RebuildSiteInput = z.infer<typeof rebuildSiteInput>

export const rebuildSite = defineOperation<RebuildSiteInput>()({
  name: 'rebuild_site',
  effect: 'write',
  demo: 'allow',
  input: rebuildSiteInput,
  right: { kind: 'ladder', action: 'site.rollback' },
  // A new release of the same live versions. rollback_site points current back at the previous one.
  reversibility: { kind: 'none', reason: 'Reversed with rollback_site. The previous release stays, and undo_change does not apply.' },
  audit: { action: 'site.rebuilt', targetType: 'site' },
  publishBudget: true,
  execute: (ctx: ServiceCtx, principal: Principal, _input: RebuildSiteInput) => ({ rebuilding: queueRequestedRebuild(ctx, principal.actor) }),
})
