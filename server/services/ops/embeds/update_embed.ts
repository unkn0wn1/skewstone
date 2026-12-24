// Change a Raise form between donation and lead. The Forms screen and a token send one schema.
import { z } from 'zod'
import { RAISE_FORM_KINDS } from '../../../../shared/embeds'
import { reason } from '../../agent/schemas'
import { undoRecordedUpdateEmbed } from '../../agent/undo-page-types-redirects-embeds'
import { setRaiseFormKind } from '../../embeds'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const updateEmbedInput = z.object({
  embed_id: z.string().trim().min(1).max(80).meta({ description: 'The embed id from list_embeds or embed_screen.', examples: ['emb_01K'] }),
  kind: z.enum(RAISE_FORM_KINDS).meta({ description: 'donation keeps the donation box. lead draws an ordinary embed, for a newsletter or other sign-up. Only a Virtuous Raise form has this kind.' }),
  reason,
}).strict()

export type UpdateEmbedInput = z.infer<typeof updateEmbedInput>

export const updateEmbed = defineOperation<UpdateEmbedInput>()({
  name: 'update_embed',
  effect: 'write',
  demo: 'allow',
  input: updateEmbedInput,
  right: { kind: 'ladder', action: 'embed.manage' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'embed.updated', targetType: 'embed' },
  execute: (ctx: ServiceCtx, principal: Principal, input: UpdateEmbedInput) =>
    setRaiseFormKind(ctx, principal.actor, input.embed_id, input.kind),
  undo: (ctx: ServiceCtx, principal: Principal, input: UpdateEmbedInput) =>
    undoRecordedUpdateEmbed(ctx, principal.actor, input.embed_id, input.reason),
})
