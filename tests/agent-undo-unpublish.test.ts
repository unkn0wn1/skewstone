// ADR 0029: unpublish_page is snapshot-undoable; undo republishes the prior sealed version via publishPage.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, pages, redirects } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { applyPageOps, requirePage } from '../server/services/pages'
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
    expect(after.publishedVersionId).toBe(before)
    expect(after.workflowState).toBe('published')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('undo restores the prior live version, not unpublished draft edits', async () => {
    const w = await world()
    const liveVersionId = requirePage(w.ctx, w.pageId).publishedVersionId
    expect(liveVersionId).toBeTruthy()

    // Unpublished draft edit after the page was live.
    const page = requirePage(w.ctx, w.pageId)
    applyPageOps(w.ctx, w.admin, w.pageId, page.draftRevision, [
      { op: 'add_block', block: { type: 'Quote', props: { text: 'Never went live.' } } },
    ])
    const draftVersionId = requirePage(w.ctx, w.pageId).draftVersionId
    expect(draftVersionId).toBeTruthy()
    expect(draftVersionId).not.toBe(liveVersionId)

    callOperation(w.ctx, w.agent, 'unpublish_page', { page_id: w.pageId, reason: REASON })
    await drain(w)

    const row = lastSnapshot(w.ctx, 'unpublish_page')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the prior live version back.' })
    await drain(w)

    const after = requirePage(w.ctx, w.pageId)
    expect(after.publishedVersionId).toBe(liveVersionId)
    expect(after.draftVersionId).toBe(draftVersionId)
    expect(after.draftVersionId).not.toBe(after.publishedVersionId)
    expect(after.workflowState).toBe('published')
  })

  it('GUI: unpublish then admin undo restores live; only the created redirect is removed', async () => {
    const w = await world()
    const path = requirePage(w.ctx, w.pageId).path
    // Older unpublish-style redirect on a different path must survive.
    w.ctx.db
      .insert(redirects)
      .values({
        id: 'redirect_other',
        siteId: w.ctx.siteId,
        fromPath: '/other-offline',
        toPath: '/',
        statusCode: 301,
        source: 'unpublish',
        createdAt: new Date().toISOString(),
      })
      .run()

    invoke(w.ctx, guiPrincipal(w.admin), 'unpublish_page', { page_id: w.pageId, redirect_to: '/' })
    await drain(w)
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!.publishedVersionId).toBeNull()
    expect(w.ctx.db.select().from(redirects).where(eq(redirects.fromPath, path)).get()?.toPath).toBe('/')

    const row = lastSnapshot(w.ctx, 'unpublish_page')
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Bring the page back.' })
    await drain(w)
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!.publishedVersionId).toBeTruthy()
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!.workflowState).toBe('published')
    expect(w.ctx.db.select().from(redirects).where(eq(redirects.fromPath, path)).get()).toBeUndefined()
    expect(w.ctx.db.select().from(redirects).where(eq(redirects.fromPath, '/other-offline')).get()?.source).toBe('unpublish')
  })
})
