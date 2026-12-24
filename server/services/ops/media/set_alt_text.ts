// Alt text on a library photo. The media panel and a token send one schema.
import { z } from 'zod'
import { writeAltText } from '../../agent/media'
import { setAltTextInput } from '../../agent/schemas'
import { undoRecordedAlt } from '../../agent/undo-media'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { setAltTextInput }
export type SetAltTextInput = z.infer<typeof setAltTextInput>

export const setAltText = defineOperation<SetAltTextInput>()({
  name: 'set_alt_text',
  effect: 'write',
  demo: 'allow',
  input: setAltTextInput,
  right: { kind: 'ladder', action: 'media.upload' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'agent.media.alt_set', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SetAltTextInput) =>
    writeAltText(ctx, principal.actor, principal.tokenId ?? null, input),
  undo: (ctx: ServiceCtx, principal: Principal, input: SetAltTextInput) =>
    undoRecordedAlt(ctx, principal.actor, input.media_id, input.reason),
})
