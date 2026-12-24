// Files added to the library. The media library and a token send one schema.
import { z } from 'zod'
import { uploadMediaFor } from '../../agent/media'
import { uploadMediaInput } from '../../agent/schemas'
import { undoRecordedUpload } from '../../agent/undo-media'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { uploadMediaInput }
export type UploadMediaInput = z.infer<typeof uploadMediaInput>

export const uploadMedia = defineOperation<UploadMediaInput>()({
  name: 'upload_media',
  effect: 'write',
  demo: 'allow',
  input: uploadMediaInput,
  right: { kind: 'ladder', action: 'media.upload' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'agent.media.uploaded', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: UploadMediaInput) =>
    uploadMediaFor(ctx, principal.actor, principal.tokenId ?? null, input),
  undo: (ctx: ServiceCtx, principal: Principal, input: UploadMediaInput) =>
    undoRecordedUpload(ctx, principal.actor, input.files, input.reason),
})
