// ADR 0029: unpublish_page is snapshot-undoable; undo republishes via the publish path.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, pages } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { requirePage } from '../server/services/pages'
import { callOperation, drain, world } from './agent-helpers'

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

describe('unpublish_page snapshot undo (ADR 0029)', () => {
  it('MCP: unpublish_page then undo_change republishes the page', async () => {
    const w = await world()
    const before = requirePage(w.ctx, w.pageId).publishedVersionId
    expect(before).toBeTruthy()

    callOperation(w.ctx, w.agent, 'unpublish_page', { page_id: w.pageId, reason: REASON })
    await drain(w)
    expect(requirePage(w.ctx, w.pageId).publishedVersionId).toBeNull()
    expect(requirePage(w.ctx, w.pageId).workflowState).toBe('unpublished')

    const row = lastSnapshot(w.ctx, 'unpublish_page')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the page back live.' })
    await drain(w)

    const after = requirePage(w.ctx, w.pageId)
    expect(after.publishedVersionId).toBeTruthy()
    expect(after.workflowState).toBe('published')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: unpublish then admin undo restores live', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'unpublish_page', { page_id: w.pageId, redirectTo: '/' })
    await drain(w)
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!.publishedVersionId).toBeNull()

    const row = lastSnapshot(w.ctx, 'unpublish_page')
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Bring the page back.' })
    await drain(w)
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!.publishedVersionId).toBeTruthy()
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!.workflowState).toBe('published')
  })
})
