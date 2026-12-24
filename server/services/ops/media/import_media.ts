// Photos fetched from a public address. A token sends one schema. The job runs later.
import { z } from 'zod'
import { importMediaFor } from '../../agent/media'
import { importMediaInput } from '../../agent/schemas'
import { undoRecordedImport } from '../../agent/undo-media'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export { importMediaInput }
export type ImportMediaInput = z.infer<typeof importMediaInput>

export const importMedia = defineOperation<ImportMediaInput>()({
  name: 'import_media',
  effect: 'write',
  demo: 'allow',
  input: importMediaInput,
  right: { kind: 'ladder', action: 'media.upload' },
  reversibility: { kind: 'undo', undo: 'snapshot' },
  audit: { action: 'agent.media.import_queued', targetType: 'job' },
  execute: (ctx: ServiceCtx, principal: Principal, input: ImportMediaInput) =>
    importMediaFor(ctx, principal.actor, principal.tokenId ?? null, input),
  undo: (ctx: ServiceCtx, principal: Principal, input: ImportMediaInput) => undoRecordedImport(ctx, principal.actor, input),
})
