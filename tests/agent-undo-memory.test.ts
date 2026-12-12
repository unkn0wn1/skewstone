// ADR 0029: memory manage writes are undoable via undo_change / admin undo.
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, memoryEntries } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { addMemory } from '../server/services/memory'
import { newId } from '../shared/ids'
import { callOperation, world } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

function lastSnapshot(ctx: Parameters<typeof callOperation>[0], op: string) {
  return ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === op)
    .at(-1)!
}

describe('memory snapshot undo', () => {
  it('MCP: add_memory then undo_change removes the note', async () => {
    const w = await world()
    const added = callOperation(w.ctx, w.agent, 'add_memory', {
      scope: 'site',
      text: 'We say supporters, not donors.',
      reason: REASON,
    }) as { entry: { id: string } }
    expect(w.ctx.db.select().from(memoryEntries).where(eq(memoryEntries.id, added.entry.id)).get()).toBeTruthy()
    const row = lastSnapshot(w.ctx, 'add_memory')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Forget that note.' })
    expect(w.ctx.db.select().from(memoryEntries).where(eq(memoryEntries.id, added.entry.id)).get()).toBeUndefined()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('MCP: delete_memory then undo_change restores the note', async () => {
    const w = await world()
    const entry = addMemory(w.ctx, w.admin, { scope: 'site', text: 'Keep the helpline number private.' })
    callOperation(w.ctx, w.agent, 'delete_memory', { memory_id: entry.id, reason: REASON })
    expect(w.ctx.db.select().from(memoryEntries).where(eq(memoryEntries.id, entry.id)).get()).toBeUndefined()
    const row = lastSnapshot(w.ctx, 'delete_memory')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the note back.' })
    const restored = w.ctx.db.select().from(memoryEntries).where(eq(memoryEntries.id, entry.id)).get()!
    expect(restored.text).toBe('Keep the helpline number private.')
    expect(restored.state).toBe('active')
  })

  it('GUI: accept_memory then admin undo returns it to proposed', async () => {
    const w = await world()
    const id = newId('memory', w.ctx.now().getTime())
    w.ctx.db
      .insert(memoryEntries)
      .values({
        id,
        siteId: w.ctx.siteId,
        scope: 'site',
        userId: null,
        text: 'Prefer short headlines.',
        state: 'proposed',
        createdBy: w.admin.id,
        createdAt: w.ctx.now().toISOString(),
      })
      .run()
    invoke(w.ctx, guiPrincipal(w.admin), 'accept_memory', { memory_id: id })
    expect(w.ctx.db.select().from(memoryEntries).where(eq(memoryEntries.id, id)).get()!.state).toBe('active')
    const row = lastSnapshot(w.ctx, 'accept_memory')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Leave it proposed.' })
    expect(w.ctx.db.select().from(memoryEntries).where(and(eq(memoryEntries.id, id), eq(memoryEntries.siteId, w.ctx.siteId))).get()!.state).toBe('proposed')
  })
})
