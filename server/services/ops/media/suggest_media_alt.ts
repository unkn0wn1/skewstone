// A suggestion for one photo. The media panel and a token send one schema. Nothing on the site is stored.
import { z } from 'zod'
import { suggestMediaAltInput } from '../../agent/schemas'
import { suggestAltForMedia } from '../../alt-text'
import { mediaDirOf } from '../../multisite/site-paths'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { suggestMediaAltInput }
export type SuggestMediaAltInput = z.infer<typeof suggestMediaAltInput>

export const suggestMediaAlt = defineOperation<SuggestMediaAltInput>()({
  name: 'suggest_media_alt',
  effect: 'read',
  demo: { deny: 'AI suggestions are turned off on the public demo.' },
  input: suggestMediaAltInput,
  right: { kind: 'ladder', action: 'media.upload' },
  audit: { action: 'ai.session_started', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SuggestMediaAltInput) =>
    suggestAltForMedia(ctx, principal.actor, input.media_id, { mediaDir: mediaDirOf(ctx) }),
})
