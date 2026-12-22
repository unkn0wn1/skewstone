import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { releases } from '../server/db/schema'
import { getPage } from '../server/services/pages'
import { readDoc } from '../server/services/pages'
import { publishPage } from '../server/services/publish-now'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { callOperation, code, drain, world, type World } from './agent-helpers'

const REASON = 'Testing a batch on one page'

type ChangeReply = { change: { id: string; status: string } }

function edit(w: World, find: string, replace: string): string {
  return (callOperation(w.ctx, w.agent, 'edit_text', { find, replace, path: '/events', reason: REASON }) as ChangeReply).change.id
}

function status(w: World, id: string): string {
  return (callOperation(w.ctx, w.agent, 'get_change', { change_id: id }) as ChangeReply).change.status
}

function liveText(w: World): string {
  const page = getPage(w.ctx, w.pageId).page
  return JSON.stringify(readDoc(w.ctx, page.publishedVersionId!))
}

function publishReleases(w: World): number {
  return w.ctx.db.select().from(releases).where(eq(releases.kind, 'publish')).all().length
}

describe('publish_changes with several changes on one page', () => {
  it('publishes them together instead of locking itself out', async () => {
    const w = await world()
    const ids = [edit(w, 'Join us', 'Come and join us'), edit(w, 'tonight', 'this evening'), edit(w, 'Sign up', 'Book a place')]
    expect(new Set(ids).size).toBe(3)
    const before = publishReleases(w)
    const reply = callOperation(w.ctx, w.agent, 'publish_changes', { change_ids: ids, reason: REASON }) as { status: string; change_ids: string[] }
    expect(reply.change_ids).toEqual(ids)
    expect(['queued', 'publishing', 'live']).toContain(reply.status)
    await drain(w)
    for (const id of ids) expect(status(w, id)).toBe('published')
    expect(publishReleases(w)).toBe(before + 1)
    const live = liveText(w)
    expect(live).toContain('Come and join us')
    expect(live).toContain('this evening')
    expect(live).toContain('Book a place')
  })

  it('works from the builder too', async () => {
    const w = await world()
    const ids = [edit(w, 'Join us', 'Come and join us'), edit(w, 'tonight', 'this evening')]
    invoke(w.ctx, guiPrincipal(w.admin), 'publish_changes', { change_ids: ids })
    await drain(w)
    for (const id of ids) expect(status(w, id)).toBe('published')
  })

  it('still refuses a different caller while the batch is on its way', async () => {
    const w = await world()
    const ids = [edit(w, 'Join us', 'Come and join us'), edit(w, 'tonight', 'this evening')]
    callOperation(w.ctx, w.agent, 'publish_changes', { change_ids: ids, reason: REASON })
    expect(await code(() => publishPage(w.ctx, w.admin2, w.pageId))).toBe('invalid_state')
    expect(await code(() => callOperation(w.ctx, w.agent, 'publish_changes', { change_ids: ids, reason: REASON }))).toBe('invalid_state')
    await drain(w)
    for (const id of ids) expect(status(w, id)).toBe('published')
  })

  it('lets an undo of one of them restore the page as it was before the batch', async () => {
    const w = await world()
    const ids = [edit(w, 'Join us', 'Come and join us'), edit(w, 'tonight', 'this evening')]
    callOperation(w.ctx, w.agent, 'publish_changes', { change_ids: ids, reason: REASON })
    await drain(w)
    callOperation(w.ctx, w.agent, 'undo_change', { change_id: ids[0], reason: REASON })
    await drain(w)
    const live = liveText(w)
    expect(live).toContain('Join us')
    expect(live).toContain('tonight')
  })
})

describe('an open change whose edits are already live', () => {
  async function stale() {
    const w = await world()
    const ids = [edit(w, 'Join us', 'Come and join us'), edit(w, 'tonight', 'this evening'), edit(w, 'Sign up', 'Book a place')]
    // Several open changes on the page, so publish_page publishes the whole draft directly and leaves them open.
    callOperation(w.ctx, w.agent, 'publish_page', { page_id: w.pageId, reason: REASON })
    await drain(w)
    expect(liveText(w)).toContain('this evening')
    for (const id of ids) expect(status(w, id)).toBe('open')
    return { w, ids }
  }

  it('says there is nothing to publish and points at discard_change', async () => {
    const { w, ids } = await stale()
    try {
      callOperation(w.ctx, w.agent, 'publish_change', { change_id: ids[1], reason: REASON })
      expect.unreachable()
    } catch (error) {
      expect((error as { code: string }).code).toBe('invalid_state')
      expect((error as Error).message).toMatch(/already live/)
      expect((error as Error).message).toMatch(/discard_change/)
    }
  })

  it('closes on discard_change without touching the live page or the draft', async () => {
    const { w, ids } = await stale()
    const liveBefore = getPage(w.ctx, w.pageId).page.publishedVersionId
    for (const id of ids) {
      const reply = callOperation(w.ctx, w.agent, 'discard_change', { change_id: id, reason: REASON }) as ChangeReply & { result: { discarded: boolean; already_live: boolean; message: string } }
      expect(reply.change.status).toBe('discarded')
      expect(reply.result.discarded).toBe(true)
      expect(reply.result.already_live).toBe(true)
      expect(reply.result.message).toMatch(/already live/)
    }
    const page = getPage(w.ctx, w.pageId).page
    expect(page.publishedVersionId).toBe(liveBefore)
    const draft = JSON.stringify(readDoc(w.ctx, page.draftVersionId!))
    expect(draft).toContain('Come and join us')
    expect(draft).toContain('this evening')
    expect(draft).toContain('Book a place')
  })

  it('still refuses to discard a pending draft someone else has edited since', async () => {
    const w = await world()
    const first = edit(w, 'Join us', 'Come and join us')
    edit(w, 'tonight', 'this evening')
    expect(await code(() => callOperation(w.ctx, w.agent, 'discard_change', { change_id: first, reason: REASON }))).toBe('conflict')
    expect(status(w, first)).toBe('open')
  })
})
