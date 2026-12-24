// Suggestions for several photos. The media library and a token send one schema. Nothing on the site is stored.
import { z } from 'zod'
import { suggestMediaAltBatchInput } from '../../agent/schemas'
import { suggestAltForMediaBatch } from '../../alt-text'
import { mediaDirOf } from '../../multisite/site-paths'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { suggestMediaAltBatchInput }
export type SuggestMediaAltBatchInput = z.infer<typeof suggestMediaAltBatchInput>

export const suggestMediaAltBatch = defineOperation<SuggestMediaAltBatchInput>()({
  name: 'suggest_media_alt_batch',
  effect: 'read',
  demo: { deny: 'AI suggestions are turned off on the public demo.' },
  input: suggestMediaAltBatchInput,
  right: { kind: 'ladder', action: 'media.upload' },
  audit: { action: 'ai.session_started', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SuggestMediaAltBatchInput) =>
    suggestAltForMediaBatch(ctx, principal.actor, { mediaDir: mediaDirOf(ctx), ids: input.ids, limit: input.limit }),
})
