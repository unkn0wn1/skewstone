// ADR 0029: update_user and set_agents_paused are snapshot-undoable.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, users } from '../server/db/schema'
import { accessOf } from '../server/services/people-access'
import { agentsPaused } from '../server/services/agent/tokens'
import { callOperation, world } from './agent-helpers'
import { invoke, guiPrincipal } from '../server/services/agent/operations'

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

describe('users and access undo (ADR 0029)', () => {
  it('MCP: update_user then undo_change restores prior role', async () => {
    const w = await world()
    expect(accessOf(w.ctx, w.editor.id)!.role).toBe('editor')
    callOperation(w.ctx, w.agent, 'update_user', { user_id: w.editor.id, role: 'publisher', reason: REASON })
    expect(accessOf(w.ctx, w.editor.id)!.role).toBe('publisher')
    const row = lastSnapshot(w.ctx, 'update_user')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the role back.' })
    expect(accessOf(w.ctx, w.editor.id)!.role).toBe('editor')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: update_user deactivate then admin undo restores active', async () => {
    const w = await world()
    expect(w.ctx.db.select().from(users).where(eq(users.id, w.publisher.id)).get()!.status).toBe('active')
    invoke(w.ctx, guiPrincipal(w.admin), 'update_user', { user_id: w.publisher.id, status: 'deactivated' })
    expect(w.ctx.db.select().from(users).where(eq(users.id, w.publisher.id)).get()!.status).toBe('deactivated')
    const row = lastSnapshot(w.ctx, 'update_user')
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Bring them back.' })
    expect(w.ctx.db.select().from(users).where(eq(users.id, w.publisher.id)).get()!.status).toBe('active')
  })

  it('MCP: set_agents_paused then undo_change restores prior kill switch', async () => {
    const w = await world()
    expect(agentsPaused(w.ctx)).toBe(false)
    callOperation(w.ctx, w.agent, 'set_agents_paused', { paused: true, reason: REASON })
    expect(agentsPaused(w.ctx)).toBe(true)
    const row = lastSnapshot(w.ctx, 'set_agents_paused')
    // A paused kill switch blocks agent calls; undo via admin GUI principal instead.
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Resume agents.' })
    expect(agentsPaused(w.ctx)).toBe(false)
  })

  it('GUI: set_agents_paused then admin undo restores prior value', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'set_agents_paused', { paused: true })
    expect(agentsPaused(w.ctx)).toBe(true)
    const row = lastSnapshot(w.ctx, 'set_agents_paused')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Clear the pause.' })
    expect(agentsPaused(w.ctx)).toBe(false)
  })
})
