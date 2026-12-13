// Publish records are the same tools for a token and a session (ADR 0005).
// list_reviews and get_review: the submitter, or anyone with review.read.
// add_review_comment is exempt: a comment does not change the published page.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { changes, reviewComments, reviews } from '../server/db/schema'
import { operationRight } from '../server/services/agent/discovery'
import { GUI_ONLY_OPERATIONS, OPERATION_BY_NAME, guiPrincipal, invoke } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { applyPageOps, createPage } from '../server/services/pages'
import { publishPage } from '../server/services/publish-now'
import { addToken, callOperation, world, type World } from './agent-helpers'

const REASON = 'The owner asked for this.'

function call(w: World, name: string, input: Record<string, unknown>, agent = w.agent) {
  return callOperation(w.ctx, agent, name, input)
}

function stripNotice(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const { site_content_notice: _notice, ...rest } = value as Record<string, unknown>
  return rest
}

function changeCount(w: World) {
  return w.ctx.db.select().from(changes).all().length
}

function publisherReview(w: World) {
  const { page } = createPage(w.ctx, w.publisher, { title: 'Publisher note', template: 'standard' })
  applyPageOps(w.ctx, w.publisher, page.id, 0, [
    { op: 'add_block', block: { type: 'RichText', props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A note.' }] }] } } } },
  ])
  return publishPage(w.ctx, w.publisher, page.id).reviewId
}

describe('reviews on MCP use the same gate as the builder', () => {
  it('lists and reads the same records, and a comment writes no change row', async () => {
    const list = OPERATION_BY_NAME.get('list_reviews')!
    expect(list.level).toBe('read')
    expect(operationRight(list)).toBe('page.read')
    const read = OPERATION_BY_NAME.get('get_review')!
    expect(read.level).toBe('read')
    expect(operationRight(read)).toBe('page.read')
    const comment = OPERATION_BY_NAME.get('add_review_comment')!
    expect(comment.undo?.kind).toBe('exempt')
    expect(operationRight(comment)).toBe('page.edit')
    const guiOnly = new Set(GUI_ONLY_OPERATIONS.map((o) => o.name))
    for (const name of ['list_reviews', 'get_review', 'add_review_comment']) expect(guiOnly.has(name), name).toBe(false)
    for (const name of ['review_approve_removed', 'review_send_back_removed']) expect(guiOnly.has(name), name).toBe(true)

    const w = await world()
    const editor = addToken(w, { name: 'Editor reviews', access: 'draft', ownerUserId: w.editor.id })
    const publisher = addToken(w, { name: 'Publisher reviews', access: 'draft', ownerUserId: w.publisher.id })
    const sharedId = w.ctx.db.select().from(reviews).where(eq(reviews.targetId, w.pageId)).get()!.id

    expect(stripNotice(await call(w, 'list_reviews', {}, editor.agent))).toEqual(await invoke(w.ctx, guiPrincipal(w.editor), 'list_reviews', {}))
    expect(stripNotice(await call(w, 'get_review', { review_id: sharedId }, editor.agent))).toEqual(
      await invoke(w.ctx, guiPrincipal(w.editor), 'get_review', { review_id: sharedId }),
    )

    const publisherList = stripNotice(await call(w, 'list_reviews', {}, publisher.agent)) as { items: { id: string }[] }
    expect(publisherList).toEqual(await invoke(w.ctx, guiPrincipal(w.publisher), 'list_reviews', {}))
    expect(publisherList.items.map((row) => row.id)).not.toContain(sharedId)

    const ownId = publisherReview(w)
    expect(stripNotice(await call(w, 'get_review', { review_id: ownId }, publisher.agent))).toEqual(
      await invoke(w.ctx, guiPrincipal(w.publisher), 'get_review', { review_id: ownId }),
    )

    const before = changeCount(w)
    const tokenComment = stripNotice(await call(w, 'add_review_comment', { review_id: ownId, body: 'From the token.', reason: REASON }, publisher.agent)) as { id: string }
    const sessionComment = (await invoke(w.ctx, guiPrincipal(w.publisher), 'add_review_comment', { review_id: ownId, body: 'From the session.' })) as { id: string }
    expect(tokenComment.id).toMatch(/^cmt_/)
    expect(sessionComment.id).toMatch(/^cmt_/)
    expect(tokenComment.id).not.toBe(sessionComment.id)
    expect(changeCount(w)).toBe(before)
    const stored = w.ctx.db.select().from(reviewComments).where(eq(reviewComments.reviewId, ownId)).all()
    expect(stored.map((row) => row.body).sort()).toEqual(['From the session.', 'From the token.'])
  })

  it('a principal with no content role is forbidden the same way on both, and a publisher cannot open someone else\'s record', async () => {
    const w = await world()
    const noneAgent = { ...w.agent, actor: { ...w.agent.actor, role: 'none' as const, isOperator: false } }
    const session = { id: w.agent.actor.id, role: 'none' as const, isOperator: false }
    const publisher = addToken(w, { name: 'Publisher reviews', access: 'draft', ownerUserId: w.publisher.id })
    const sharedId = w.ctx.db.select().from(reviews).where(eq(reviews.targetId, w.pageId)).get()!.id

    async function failure(fn: () => unknown) {
      try {
        await fn()
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(AppError)
        return error as AppError
      }
    }

    const tokenList = stripNotice(await call(w, 'list_reviews', {}, noneAgent)) as { items: { id: string }[] }
    const sessionList = await invoke(w.ctx, guiPrincipal(session), 'list_reviews', {})
    expect(tokenList).toEqual(sessionList)
    expect(tokenList.items.map((row) => row.id)).not.toContain(sharedId)

    const tokenGet = await failure(() => call(w, 'get_review', { review_id: sharedId }, noneAgent))
    const sessionGet = await failure(() => invoke(w.ctx, guiPrincipal(session), 'get_review', { review_id: sharedId }))
    expect(tokenGet.code).toBe(sessionGet.code)
    expect(tokenGet.message).toBe(sessionGet.message)

    const tokenComment = await failure(() => call(w, 'add_review_comment', { review_id: sharedId, body: 'No.', reason: REASON }, noneAgent))
    const sessionComment = await failure(() => invoke(w.ctx, guiPrincipal(session), 'add_review_comment', { review_id: sharedId, body: 'No.' }))
    expect(tokenComment.code).toBe('forbidden')
    expect(tokenComment.message).toBe(sessionComment.message)

    const tokenPub = await failure(() => call(w, 'get_review', { review_id: sharedId }, publisher.agent))
    const sessionPub = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'get_review', { review_id: sharedId }))
    expect(tokenPub.code).toBe('forbidden')
    expect(tokenPub.message).toBe(sessionPub.message)
    expect(w.ctx.db.select().from(reviewComments).where(eq(reviewComments.reviewId, sharedId)).all()).toEqual([])
  })
})
