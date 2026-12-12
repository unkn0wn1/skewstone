// A session write and a token write of create_page / build_page_brief open the same content change.
// undo_change from the session takes the published page offline, the same as a token.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { changes, pages, sites } from '../server/db/schema'
import { assistantText, mockProvider } from '../server/services/ai-provider'
import { changeTargets, type ChangeRow } from '../server/services/agent/changes'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { callOperation, drain, world, type World } from './agent-helpers'
import { readSettings } from '../shared/settings'

const REASON = 'The owner asked for this page.'
const RICH = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Join us on Thursday evening.' }] }] }
const SIMPLE = {
  kind: 'plan',
  plan: {
    title: 'Volunteer evening',
    slug: 'volunteer-evening',
    template: 'standard',
    purpose: 'Invite people to a volunteer evening',
    audience: 'Existing supporters',
    usage: 'standard',
    contentNotes: 'We meet on Thursdays.',
    cta: { kind: 'none' },
    tone: 'primary',
    sections: [{ type: 'RichText', purpose: 'The invitation', props: { content: RICH } }],
    seoTitle: 'Volunteer evening',
    seoDescription: 'Join us on Thursday evening.',
    summary: "Here's what I'll build: a short invitation.",
  },
}

function shape(row: ChangeRow) {
  return {
    kind: row.kind,
    status: row.status,
    targets: changeTargets(row).map((t) => ({ type: t.type, created: t.created === true, actions: [...t.actions].sort() })),
  }
}

function row(w: World, id: string): ChangeRow {
  return w.ctx.db.select().from(changes).where(eq(changes.id, id)).get()!
}

function enableAi(w: World, replies: unknown[]) {
  const current = w.ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, w.ctx.siteId)).get()!
  const settings = readSettings(current.settings)
  w.ctx.db.update(sites).set({ settings: { ...settings, ai: { ...settings.ai, enabled: true, smallModel: 'grok-small' } } }).where(eq(sites.id, w.ctx.siteId)).run()
  w.ctx.aiProvider = mockProvider(replies.map((reply) => assistantText(JSON.stringify(reply))))
}

describe('session and token writes share one content change', () => {
  it('create_page matches, publish from the builder sends it, and undo_change takes the page offline', async () => {
    const w = await world()
    const session = (await invoke(w.ctx, guiPrincipal(w.admin), 'create_page', { title: 'Session page', template: 'standard', slug: 'session-page' })) as { page: { id: string }; changeId: string }
    const token = callOperation(w.ctx, w.agent, 'create_page', { title: 'Token page', page_type: 'standard', slug: 'token-page', reason: REASON }) as { change: { id: string }; result: { page_id: string } }
    const sessionRow = row(w, session.changeId)
    const tokenRow = row(w, token.change.id)
    expect(sessionRow.tokenId).toBeNull()
    expect(sessionRow.sessionId).toBeNull()
    expect(sessionRow.ownerUserId).toBe(w.admin.id)
    expect(tokenRow.tokenId).toBe(w.agent.token.id)
    expect(tokenRow.ownerUserId).toBe(w.admin.id)
    expect(shape(sessionRow)).toEqual(shape(tokenRow))
    expect(shape(sessionRow).targets).toEqual([{ type: 'page', created: true, actions: ['create_page'] }])

    const published = (await invoke(w.ctx, guiPrincipal(w.admin), 'publish_page', { page_id: session.page.id, overrideReason: 'Publish the session page.' })) as { jobId: string; reviewId: string }
    expect(published.jobId).toBeTruthy()
    expect(published.reviewId).toBeTruthy()
    callOperation(w.ctx, w.agent, 'publish_change', { change_id: token.change.id })
    await drain(w)
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, session.page.id)).get()?.publishedVersionId).toBeTruthy()
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, token.result.page_id)).get()?.publishedVersionId).toBeTruthy()

    const undone = (await invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: session.changeId, reason: 'Take the session page down.' })) as { result: { pages_taken_offline: string[] } }
    const tokenUndone = (await callOperation(w.ctx, w.agent, 'undo_change', { change_id: token.change.id, reason: 'Take the token page down.' })) as { result: { pages_taken_offline: string[] } }
    expect(undone.result.pages_taken_offline).toEqual(['Session page'])
    expect(tokenUndone.result.pages_taken_offline).toEqual(['Token page'])
    await drain(w)
    for (const id of [session.page.id, token.result.page_id]) {
      const page = w.ctx.db.select().from(pages).where(eq(pages.id, id)).get()!
      expect(page.publishedVersionId).toBeNull()
      expect(page.deletedAt).toBeNull()
    }
    expect(row(w, session.changeId).status).toBe('undone')
    expect(row(w, token.change.id).status).toBe('undone')
  })

  it('discard_change from the session bins the new page', async () => {
    const w = await world()
    const session = (await invoke(w.ctx, guiPrincipal(w.admin), 'create_page', { title: 'Throwaway', template: 'standard', slug: 'throwaway' })) as { page: { id: string }; changeId: string }
    await invoke(w.ctx, guiPrincipal(w.admin), 'discard_change', { change_id: session.changeId })
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, session.page.id)).get()?.deletedAt).toBeTruthy()
    expect(row(w, session.changeId).status).toBe('discarded')
  })

  it('build_page_brief from a session matches a token build, and the session can undo it', async () => {
    const w = await world()
    enableAi(w, [SIMPLE, { ...SIMPLE, plan: { ...SIMPLE.plan, slug: 'volunteer-evening-2', title: 'Volunteer evening two' } }])
    const tokenBrief = (await callOperation(w.ctx, w.agent, 'start_page_brief', { prompt: 'A volunteer evening for existing supporters.', reason: REASON })) as { id: string; state: string }
    expect(tokenBrief.state).toBe('planned')
    const tokenBuilt = (await callOperation(w.ctx, w.agent, 'build_page_brief', { brief_id: tokenBrief.id, reason: REASON })) as { pageId: string; changeId: string }
    const sessionBrief = (await invoke(w.ctx, guiPrincipal(w.admin), 'start_page_brief', { prompt: 'A volunteer evening for existing supporters.' })) as { id: string; state: string }
    expect(sessionBrief.state).toBe('planned')
    const sessionBuilt = (await invoke(w.ctx, guiPrincipal(w.admin), 'build_page_brief', { brief_id: sessionBrief.id })) as { pageId: string; changeId: string }

    const sessionRow = row(w, sessionBuilt.changeId)
    const tokenRow = row(w, tokenBuilt.changeId)
    expect(sessionRow.tokenId).toBeNull()
    expect(sessionRow.ownerUserId).toBe(w.admin.id)
    expect(tokenRow.tokenId).toBe(w.agent.token.id)
    expect(shape(sessionRow).kind).toBe('content')
    expect(shape(sessionRow).status).toBe(shape(tokenRow).status)
    expect(shape(sessionRow).targets[0]).toMatchObject({ type: 'page', created: true })
    expect(shape(sessionRow).targets[0]!.actions).toEqual(shape(tokenRow).targets[0]!.actions)

    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_page', { page_id: sessionBuilt.pageId, overrideReason: 'Publish the brief page.' })
    await drain(w)
    const undone = (await invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: sessionBuilt.changeId, reason: 'Take the brief page down.' })) as { result: { pages_taken_offline: string[] } }
    expect(undone.result.pages_taken_offline).toEqual(['Volunteer evening two'])
    await drain(w)
    const page = w.ctx.db.select().from(pages).where(eq(pages.id, sessionBuilt.pageId)).get()!
    expect(page.publishedVersionId).toBeNull()
    expect(page.deletedAt).toBeNull()
    expect(row(w, sessionBuilt.changeId).status).toBe('undone')
  })
})
