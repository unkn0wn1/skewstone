// Focal point on a library photo. The media panel and a token send one schema.
import { z } from 'zod'
import { writeFocalPoint } from '../../agent/media'
import { setMediaFocalPointInput } from '../../agent/schemas'
import { undoRecordedFocal } from '../../agent/undo-media'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { setMediaFocalPointInput }
export type SetMediaFocalPointInput = z.infer<typeof setMediaFocalPointInput>

export const setMediaFocalPoint = defineOperation<SetMediaFocalPointInput>()({
  name: 'set_media_focal_point',
  effect: 'write',
  demo: 'allow',
  input: setMediaFocalPointInput,
  right: { kind: 'ladder', action: 'media.upload' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'agent.media.focal_set', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SetMediaFocalPointInput) =>
    writeFocalPoint(ctx, principal.actor, principal.tokenId ?? null, input),
  undo: (ctx: ServiceCtx, principal: Principal, input: SetMediaFocalPointInput) =>
    undoRecordedFocal(ctx, principal.actor, input.media_id, input.reason),
})
