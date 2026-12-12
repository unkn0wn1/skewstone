// Snapshot capture/restore for assistant memory writes (ADR 0029).
import { and, eq } from 'drizzle-orm'
import { memoryEntries } from '../../db/schema'
import type { ServiceCtx } from '../context'
import { notFound } from '../errors'
import type { OperationUndo } from './undo'

type EntrySnap = {
  id: string
  scope: 'site' | 'user'
  userId: string | null
  text: string
  state: 'proposed' | 'active'
  createdBy: string
  createdAt: string
}

function memoryIdOf(input: unknown): string {
  const raw = input as { memory_id?: string; memoryId?: string }
  return raw.memory_id ?? raw.memoryId ?? ''
}

function rowToSnap(row: typeof memoryEntries.$inferSelect): EntrySnap {
  return {
    id: row.id,
    scope: row.scope,
    userId: row.userId,
    text: row.text,
    state: row.state,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  }
}

function insertSnap(ctx: ServiceCtx, s: EntrySnap) {
  ctx.db
    .insert(memoryEntries)
    .values({
      id: s.id,
      siteId: ctx.siteId,
      scope: s.scope,
      userId: s.userId,
      text: s.text,
      state: s.state,
      createdBy: s.createdBy,
      createdAt: s.createdAt,
    })
    .run()
}

/** add_memory: undo deletes the created entry. */
export const addMemoryUndo: OperationUndo = {
  kind: 'snapshot',
  capture: () => ({ createdId: null as string | null }),
  after: (_ctx, _input, result) => {
    const entry = (result as { entry?: { id?: string } } | undefined)?.entry
    return { createdId: entry?.id ?? null }
  },
  restore: (ctx, snap) => {
    const id = (snap as { createdId: string | null }).createdId
    if (!id) return
    ctx.db.delete(memoryEntries).where(and(eq(memoryEntries.id, id), eq(memoryEntries.siteId, ctx.siteId))).run()
  },
}

/** delete_memory: undo re-inserts the prior row; undoing that undo deletes again. */
export const deleteMemoryUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = memoryIdOf(input)
    const row = ctx.db.select().from(memoryEntries).where(and(eq(memoryEntries.id, id), eq(memoryEntries.siteId, ctx.siteId))).get()
    return { id, entry: row ? rowToSnap(row) : null }
  },
  restore: (ctx, snap) => {
    const s = snap as { id: string; entry: EntrySnap | null }
    if (s.entry) {
      const existing = ctx.db.select().from(memoryEntries).where(and(eq(memoryEntries.id, s.entry.id), eq(memoryEntries.siteId, ctx.siteId))).get()
      if (!existing) insertSnap(ctx, s.entry)
      return
    }
    ctx.db.delete(memoryEntries).where(and(eq(memoryEntries.id, s.id), eq(memoryEntries.siteId, ctx.siteId))).run()
  },
}

/** accept_memory: undo returns the entry to proposed. */
export const acceptMemoryUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = memoryIdOf(input)
    const row = ctx.db.select().from(memoryEntries).where(and(eq(memoryEntries.id, id), eq(memoryEntries.siteId, ctx.siteId))).get()
    if (!row) throw notFound('That memory entry')
    return { id, state: row.state }
  },
  restore: (ctx, snap, _actor) => {
    const s = snap as { id: string; state: 'proposed' | 'active' }
    ctx.db.update(memoryEntries).set({ state: s.state }).where(and(eq(memoryEntries.id, s.id), eq(memoryEntries.siteId, ctx.siteId))).run()
    void _actor
  },
}
