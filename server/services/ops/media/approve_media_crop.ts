// A crop on a library photo. The crop dialog and a token send one schema.
import { z } from 'zod'
import { approveMediaCropInput } from '../../agent/schemas'
import { undoRecordedCrop } from '../../agent/undo-media'
import { approveCrop } from '../../media'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { approveMediaCropInput }
export type ApproveMediaCropInput = z.infer<typeof approveMediaCropInput>

export const approveMediaCrop = defineOperation<ApproveMediaCropInput>()({
  name: 'approve_media_crop',
  effect: 'write',
  demo: 'allow',
  input: approveMediaCropInput,
  right: { kind: 'ladder', action: 'media.upload' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'media.crop_approved', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ApproveMediaCropInput) =>
    approveCrop(ctx, principal.actor, input.media_id, { ratio: input.ratio, breakpoint: input.breakpoint, rect: input.rect }),
  undo: (ctx: ServiceCtx, principal: Principal, input: ApproveMediaCropInput) =>
    undoRecordedCrop(ctx, principal.actor, input.media_id, input.reason),
})
