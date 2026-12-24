// Kit pictures copied into the library. The builder and a token send one schema.
import { z } from 'zod'
import { importKitMediaInput } from '../../agent/schemas'
import { undoRecordedKitImport } from '../../agent/undo-media'
import { importKitMedia as storeKitMedia } from '../../kits/import'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { importKitMediaInput }
export type ImportKitMediaInput = z.infer<typeof importKitMediaInput>

export const importKitMedia = defineOperation<ImportKitMediaInput>()({
  name: 'import_kit_media',
  effect: 'write',
  demo: 'allow',
  input: importKitMediaInput,
  right: { kind: 'ladder', action: 'media.upload' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'agent.media.uploaded', targetType: 'media' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ImportKitMediaInput) =>
    storeKitMedia(ctx, principal.actor, input, principal.tokenId ?? null),
  undo: (ctx: ServiceCtx, principal: Principal, input: ImportKitMediaInput) =>
    undoRecordedKitImport(ctx, principal.actor, input.key, input.media, input.reason),
})
