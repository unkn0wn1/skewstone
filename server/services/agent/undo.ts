// Undo policy for registry ops (ADR 0029). Mutating ops must declare one; reads declare nothing.
import type { ServiceCtx } from '../context'

/** Opaque prior state for a snapshot-kind write. Shape is owned by the op's capture/restore pair. */
export type UndoSnapshot = unknown

/**
 * How a mutating write can be reversed.
 * - draft: already in the draft → publish → undo_change (or builder OT) pipeline.
 * - snapshot: invoke will capture prior state, store it on the change log, undo restores it (wired per area).
 * - exempt: security, irreversible, or external side effects — audited, not undone via undo_change.
 */
export type OperationUndo =
  | { kind: 'draft' }
  | {
      kind: 'snapshot'
      capture: (ctx: ServiceCtx, input: unknown) => UndoSnapshot | Promise<UndoSnapshot>
      restore: (ctx: ServiceCtx, snapshot: UndoSnapshot) => void | Promise<void>
    }
  | { kind: 'exempt'; reason: string }

export const DRAFT_UNDO: OperationUndo = { kind: 'draft' }

/** Temporary gap until the named area PR implements snapshot undo (ADR 0029). */
export const todoUndo = (area: string): OperationUndo => ({ kind: 'exempt', reason: `TODO(0029): ${area}` })

export const exemptUndo = (reason: string): OperationUndo => ({ kind: 'exempt', reason })

export function isTodoUndo(undo: OperationUndo | undefined): undo is { kind: 'exempt'; reason: string } {
  return !!undo && undo.kind === 'exempt' && undo.reason.startsWith('TODO(0029):')
}
