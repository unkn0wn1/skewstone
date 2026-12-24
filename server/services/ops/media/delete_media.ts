// A library file moved to the bin. The media panel and a token send one schema.
import { z } from 'zod'
import { deleteMediaInput } from '../../agent/schemas'
import { undoRecordedDelete } from '../../agent/undo-media'
import { binMedia } from '../../media'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { deleteMediaInput }
export type DeleteMediaInput = z.infer<typeof deleteMediaInput>

const NOTE = 'The photo is in the bin. Undo this change to restore it; list_media with deleted: true shows the bin.'

export const deleteMedia = defineOperation<DeleteMediaInput>()({
  name: 'delete_media',
  effect: 'write',
  demo: 'allow',
  input: deleteMediaInput,
  right: { kind: 'ladder', action: 'media.delete' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'media.binned', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: DeleteMediaInput) => {
    binMedia(ctx, principal.actor, input.media_id)
    return { ok: true, media_id: input.media_id, note: NOTE }
  },
  undo: (ctx: ServiceCtx, principal: Principal, input: DeleteMediaInput) =>
    undoRecordedDelete(ctx, principal.actor, input.media_id, input.reason),
})
