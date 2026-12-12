// ADR 0029: delete_page is snapshot-undoable; undo restores from the bin (and republishes if it was live).
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, pages } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { applyPageOps, createPage, requirePage } from '../server/services/pages'
import { publishPage } from '../server/services/publish-now'
import { callOperation, drain, handlers, world } from './agent-helpers'
import { runJobsOnce } from '../server/services/jobs'
import { code } from './agent-helpers'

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

describe('delete_page snapshot undo (ADR 0029)', () => {
  it('MCP: delete_page then undo_change restores a draft page; list_pages deleted lists the bin', async () => {
    const w = await world()
    const { page } = createPage(w.ctx, w.admin, { title: 'Bin draft', template: 'standard', slug: `bin-draft-${Date.now()}` })
    callOperation(w.ctx, w.agent, 'delete_page', { page_id: page.id, reason: REASON })
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, page.id)).get()!.deletedAt).toBeTruthy()

    const bin = callOperation(w.ctx, w.agent, 'list_pages', { deleted: true }) as {
      deleted: boolean
      pages: { page_id: string }[]
    }
    expect(bin.deleted).toBe(true)
    expect(bin.pages.some((p) => p.page_id === page.id)).toBe(true)

    const row = lastSnapshot(w.ctx, 'delete_page')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the page back.' })
    expect(requirePage(w.ctx, page.id).deletedAt).toBeNull()
    expect(requirePage(w.ctx, page.id).publishedVersionId).toBeNull()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('undo restores the prior live version id, not unpublished draft edits', async () => {
    const w = await world()
    const { page } = createPage(w.ctx, w.admin, { title: 'Live then bin', template: 'standard', slug: `live-bin-${Date.now()}` })
    applyPageOps(w.ctx, w.admin, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Live copy.' } } }])
    publishPage(w.ctx, w.admin, page.id)
    await runJobsOnce(w.ctx, handlers)
    const liveVersionId = requirePage(w.ctx, page.id).publishedVersionId
    expect(liveVersionId).toBeTruthy()

    applyPageOps(w.ctx, w.admin, page.id, requirePage(w.ctx, page.id).draftRevision, [
      { op: 'add_block', block: { type: 'Quote', props: { text: 'Never live.' } } },
    ])
    const draftVersionId = requirePage(w.ctx, page.id).draftVersionId
    expect(draftVersionId).not.toBe(liveVersionId)

    callOperation(w.ctx, w.agent, 'delete_page', { page_id: page.id, reason: REASON })
    await drain(w)
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, page.id)).get()!.deletedAt).toBeTruthy()
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, page.id)).get()!.publishedVersionId).toBeNull()

    const row = lastSnapshot(w.ctx, 'delete_page')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Bring the live page back.' })
    await drain(w)

    const after = requirePage(w.ctx, page.id)
    expect(after.deletedAt).toBeNull()
    expect(after.publishedVersionId).toBe(liveVersionId)
    expect(after.draftVersionId).toBe(draftVersionId)
    expect(after.workflowState).toBe('published')
  })

  it('GUI: bin Restore undoes the delete; taken path restores as moved draft; purge conflicts', async () => {
    const w = await world()
    const { page } = createPage(w.ctx, w.admin, { title: 'GUI bin', template: 'standard', slug: `gui-bin-${Date.now()}` })
    invoke(w.ctx, guiPrincipal(w.admin), 'delete_page', { page_id: page.id })
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, page.id)).get()!.deletedAt).toBeTruthy()

    const row = lastSnapshot(w.ctx, 'delete_page')
    expect(row.tokenId).toBeNull()
    const free = (await invoke(w.ctx, guiPrincipal(w.admin), 'restore_page_from_bin', { page_id: page.id })) as {
      moved: boolean
      page: { path: string }
    }
    expect(free.moved).toBe(false)
    expect(requirePage(w.ctx, page.id).deletedAt).toBeNull()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')

    // Re-delete a live page, occupy its path → restore moves to a free draft address and does not republish.
    applyPageOps(w.ctx, w.admin, page.id, requirePage(w.ctx, page.id).draftRevision, [
      { op: 'add_block', block: { type: 'Quote', props: { text: 'Live again.' } } },
    ])
    publishPage(w.ctx, w.admin, page.id)
    await drain(w)
    const liveVersionId = requirePage(w.ctx, page.id).publishedVersionId
    expect(liveVersionId).toBeTruthy()
    const oldPath = requirePage(w.ctx, page.id).path

    invoke(w.ctx, guiPrincipal(w.admin), 'delete_page', { page_id: page.id })
    await drain(w)
    createPage(w.ctx, w.admin, { title: 'Taken', template: 'standard', slug: oldPath.replace(/^\//, '') })
    const movedRes = (await invoke(w.ctx, guiPrincipal(w.admin), 'restore_page_from_bin', { page_id: page.id })) as {
      moved: boolean
      page: { path: string; publishedVersionId: string | null }
    }
    expect(movedRes.moved).toBe(true)
    expect(movedRes.page.path).toMatch(/-restored/)
    expect(movedRes.page.path).not.toBe(oldPath)
    expect(requirePage(w.ctx, page.id).publishedVersionId).toBeNull()
    expect(requirePage(w.ctx, page.id).workflowState).not.toBe('published')

    // Purge the bin row → restore conflicts (no row left to bring back).
    const { page: doomed } = createPage(w.ctx, w.admin, { title: 'Purge me', template: 'standard', slug: `purge-${Date.now()}` })
    invoke(w.ctx, guiPrincipal(w.admin), 'delete_page', { page_id: doomed.id })
    w.ctx.db.delete(pages).where(eq(pages.id, doomed.id)).run()
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.admin), 'restore_page_from_bin', { page_id: doomed.id }))).toBe('conflict')
  })
})
