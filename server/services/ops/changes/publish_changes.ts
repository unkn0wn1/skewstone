// Publish several open changes together. They wait on the site publish queue and go live as one rebuild.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { publishChanges } from '../../agent/publish-changes'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const publishChangesInput = z.object({
  change_ids: z.array(z.string().trim().min(1).max(80)).min(1).max(50).meta({ description: 'Open change ids to publish together.', examples: [['chg_01K']] }),
  note: z.string().trim().max(500).optional().meta({ description: 'A short note for the record.' }),
  reason: reason.optional(),
}).strict()

export type PublishChangesInput = z.infer<typeof publishChangesInput>

export const publishChangesOp = defineOperation<PublishChangesInput>()({
  name: 'publish_changes',
  effect: 'write',
  demo: 'allow',
  input: publishChangesInput,
  right: { kind: 'ladder', action: 'page.edit' },
  reversibility: { kind: 'none', reason: 'Undo each change with undo_change. rollback_site restores the previous release.' },
  audit: { action: 'agent.changes.published', targetType: 'agent_change' },
  publishBudget: true,
  execute: (ctx: ServiceCtx, principal: Principal, input: PublishChangesInput) => publishChanges(ctx, principal, input),
})
