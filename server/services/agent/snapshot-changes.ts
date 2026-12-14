// Snapshot-kind rows on the shared `changes` table (ADR 0029). invoke records them; undo_change restores them.
import { and, eq } from 'drizzle-orm'
import { newId } from '../../../shared/ids'
import { changes } from '../../db/schema'
import { audit } from '../audit'
import { inTx, iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError } from '../errors'
import type { Principal } from './principal'
import type { SignedInAgent } from './tokens'
import type { OperationUndo, UndoSnapshot } from './undo'

export type SnapshotEnvelope = {
  op: string
  input: unknown
  before: UndoSnapshot
}

/** Minimal op shape so this module does not import the operation table (cycle). */
export type SnapshotCapableOp = {
  name: string
  level: string
  undo?: OperationUndo
}

let resolveSnapshotOp: (name: string) => SnapshotCapableOp | undefined = () => undefined

/**
 * Whether the undoer may reverse this op. Wired from operations.ts to re-run the original op's
 * can() (and token deny rules when an agent undoes) — not merely undo_change's own permission.
 */
let assertMayUndoSnapshotOp: (opName: string, actor: ActingAs, agent?: SignedInAgent) => void = (opName) => {
  throw new AppError('internal', `Snapshot undo authorizer is not wired (op "${opName}").`)
}

/** Called once from operations.ts after OPERATION_BY_NAME is built (avoids ESM require cycles). */
export function setSnapshotOpResolver(fn: (name: string) => SnapshotCapableOp | undefined): void {
  resolveSnapshotOp = fn
}

/** Called once from operations.ts with canCallAsActor / canCallOperation against the original op. */
export function setSnapshotUndoAuthorizer(fn: (opName: string, actor: ActingAs, agent?: SignedInAgent) => void): void {
  assertMayUndoSnapshotOp = fn
}

export function opForSnapshotUndo(name: string): SnapshotCapableOp | undefined {
  return resolveSnapshotOp(name)
}

export function reasonFromInput(input: unknown, via: Principal['via']): string {
  const reason = typeof (input as { reason?: unknown } | null)?.reason === 'string' ? (input as { reason: string }).reason.trim() : ''
  if (reason.length >= 5) return reason.slice(0, 500)
  if (via === 'gui') return 'Changed from the builder.'
  if (via === 'chat') return 'Changed from the builder assistant.'
  return 'Changed via an agent token.'
}

/** After a snapshot-kind write succeeds: insert a published change row holding the prior state. */
export function recordSnapshotChange(ctx: ServiceCtx, principal: Principal, opName: string, input: unknown, before: UndoSnapshot): string {
  const id = newId('agentChange', ctx.now().getTime())
  const now = iso(ctx)
  const envelope: SnapshotEnvelope = { op: opName, input, before }
  ctx.db
    .insert(changes)
    .values({
      id,
      siteId: ctx.siteId,
      tokenId: principal.tokenId ?? null,
      sessionId: principal.sessionId ?? null,
      ownerUserId: principal.actor.id,
      kind: 'snapshot',
      title: opName.slice(0, 120),
      reason: reasonFromInput(input, principal.via),
      status: 'published',
      targets: [],
      snapshot: envelope,
      undoOf: null,
      createdAt: now,
      updatedAt: now,
      appliedAt: now,
      publishedAt: now,
    })
    .run()
  audit(ctx, principal.actor, 'change.snapshot.recorded', { type: 'change', id }, { op: opName })
  return id
}

function snapshotUndo(o: SnapshotCapableOp): Extract<OperationUndo, { kind: 'snapshot' }> {
  if (o.level === 'read' || o.undo?.kind !== 'snapshot') throw new AppError('internal', `Op "${o.name}" is not a snapshot undo.`)
  return o.undo
}

/**
 * Run a mutating handler with capture → write → record. Used by invoke for snapshot-kind ops.
 * Keeps sync return when capture and run are sync; otherwise returns a Promise.
 */
export function runWithSnapshotUndo(
  ctx: ServiceCtx,
  principal: Principal,
  o: SnapshotCapableOp,
  input: unknown,
  run: () => unknown,
): unknown {
  const undo = snapshotUndo(o)
  const captured = undo.capture(ctx, input)
  const go = (before: UndoSnapshot): unknown => {
    // Before the handler: an owned content change is still open. After sendChange it is not,
    // so deciding here is what stops a second snapshot row for the same publish.
    const skip = undo.skipRecord?.(ctx, input, principal) === true
    const finish = (result: unknown): unknown => {
      if (skip) return result
      const enriched = undo.after ? undo.after(ctx, input, result, before) : before
      const record = (snap: UndoSnapshot) => {
        recordSnapshotChange(ctx, principal, o.name, input, snap)
        return result
      }
      if (enriched instanceof Promise) return enriched.then(record)
      return record(enriched)
    }
    const result = run()
    if (result instanceof Promise) return result.then(finish)
    return finish(result)
  }
  if (captured instanceof Promise) return captured.then(go)
  return go(captured)
}

export async function undoSnapshotChange(
  ctx: ServiceCtx,
  row: typeof changes.$inferSelect,
  input: { reason: string; actor: ActingAs; agent?: SignedInAgent },
): Promise<{ undoId: string; originalId: string }> {
  if (row.kind !== 'snapshot') throw new AppError('internal', 'Not a snapshot change.')
  if (row.status !== 'published') {
    throw new AppError('invalid_state', row.status === 'undone' ? `Change ${row.id} was already undone.` : `Change ${row.id} is "${row.status}". Only a published change can be undone.`, undefined, { status: row.status })
  }
  const envelope = row.snapshot as SnapshotEnvelope | null
  if (!envelope || typeof envelope.op !== 'string') throw new AppError('invalid_state', `Change ${row.id} has no snapshot payload.`)
  const o = resolveSnapshotOp(envelope.op)
  // Re-authorize as the original write first, before saying why a row cannot be undone.
  if (o && o.level !== 'read') assertMayUndoSnapshotOp(envelope.op, input.actor, input.agent)
  if (!o || o.level === 'read' || o.undo?.kind !== 'snapshot') {
    if (o?.undo?.kind === 'exempt') {
      throw new AppError('invalid_state', `Change ${row.id} (${envelope.op}) cannot be undone: ${o.undo.reason} Nothing was changed.`)
    }
    throw new AppError('invalid_state', `Cannot restore op "${envelope.op}".`)
  }
  const undo = o.undo

  const record = (nowBefore: UndoSnapshot) =>
    inTx(ctx, () => {
      const now = iso(ctx)
      ctx.db.update(changes).set({ status: 'undone', updatedAt: now }).where(and(eq(changes.id, row.id), eq(changes.status, 'published'))).run()
      const undoId = newId('agentChange', ctx.now().getTime())
      const undoEnvelope: SnapshotEnvelope = { op: envelope.op, input: envelope.input, before: nowBefore }
      ctx.db
        .insert(changes)
        .values({
          id: undoId,
          siteId: ctx.siteId,
          tokenId: row.tokenId,
          sessionId: row.sessionId,
          ownerUserId: input.actor.id,
          kind: 'snapshot',
          title: `Undo: ${row.title}`.slice(0, 120),
          reason: input.reason.slice(0, 500),
          status: 'published',
          targets: [],
          snapshot: undoEnvelope,
          undoOf: row.id,
          createdAt: now,
          updatedAt: now,
          appliedAt: now,
          publishedAt: now,
        })
        .run()
      audit(ctx, input.actor, 'change.snapshot.undone', { type: 'change', id: row.id }, { undoId, op: envelope.op, reason: input.reason })
      return { undoId, originalId: row.id }
    })

  const nowBefore = await undo.capture(ctx, envelope.input)
  // Restore may be async (plugin registry reload). Only record the undo after it succeeds.
  await undo.restore(ctx, envelope.before, input.actor)
  return record(nowBefore)
}

/** Whether a recorded snapshot row can still be undone: its op is still registered and still snapshot-undoable. */
export function snapshotRowUndoable(row: { kind: string; snapshot: unknown }): boolean {
  if (row.kind !== 'snapshot') return true
  const op = (row.snapshot as SnapshotEnvelope | null)?.op
  const o = typeof op === 'string' ? resolveSnapshotOp(op) : undefined
  return !!o && o.level !== 'read' && o.undo?.kind === 'snapshot'
}
