// Page briefs are the same tools for a token and a session (ADR 0005). Build composes create_page and,
// when a type is saved, define_page_type, so those undo classes apply. Start and answer are exempt.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { changes, pages, sites } from '../server/db/schema'
import { assistantText, mockProvider } from '../server/services/ai-provider'
import { operationRight } from '../server/services/agent/discovery'
import { guiPrincipal, invoke, GUI_ONLY_OPERATIONS, OPERATION_BY_NAME } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { getPage } from '../server/services/pages'
import { listTemplates } from '../server/services/templates'
import { readSettings } from '../shared/settings'
import { addToken, callOperation, code, drain, world, type World } from './agent-helpers'

const REASON = 'The owner asked for this page.'
const DENIED = "You don't have permission to do that."

const QUESTION = {
  kind: 'question',
  question: {
    id: 'audience',
    prompt: 'Who is it mainly for?',
    chips: ['Existing supporters', 'New visitors'],
    allowFreeText: true,
  },
}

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

const PLAN = {
  kind: 'plan',
  plan: {
    title: 'Winter blanket appeal',
    slug: 'winter-blanket-appeal',
    template: 'campaign',
    purpose: 'Raise gifts for blankets',
    audience: 'Existing supporters',
    usage: 'campaign',
    contentNotes: 'A story, photos later.',
    cta: { kind: 'donation', label: 'Donate now', href: '#donate' },
    tone: 'primary',
    sections: [
      { type: 'Hero', purpose: 'Open the appeal' },
      { type: 'ImpactTiers', purpose: 'Gift amounts' },
      { type: 'DonationProgress', purpose: 'Progress' },
      { type: 'MatchBanner', purpose: 'Match' },
      { type: 'StoryBeforeAfter', purpose: 'Story' },
      { type: 'TrustStrip', purpose: 'Trust' },
      { type: 'CallToAction', purpose: 'Ask' },
    ],
    seoTitle: 'Winter blanket appeal',
    seoDescription: 'Help keep street animals warm.',
    summary: "Here's what I'll build: a winter blanket appeal with story, amounts, progress and an ask.",
  },
}

const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

function enableAi(w: World, replies: unknown[]) {
  const current = w.ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, w.ctx.siteId)).get()!
  const settings = readSettings(current.settings)
  w.ctx.db.update(sites).set({ settings: { ...settings, ai: { ...settings.ai, enabled: true, smallModel: 'grok-small' } } }).where(eq(sites.id, w.ctx.siteId)).run()
  w.ctx.aiProvider = mockProvider(replies.map((reply) => assistantText(JSON.stringify(reply))))
}

function pageShape(w: World, pageId: string) {
  const pack = getPage(w.ctx, pageId)
  return {
    title: pack.page.title,
    template: pack.page.template,
    workflow: pack.page.workflowState,
    publishedVersionId: pack.page.publishedVersionId,
    deletedAt: pack.page.deletedAt,
    types: pack.doc.blocks.map((b) => b.type),
    seoTitle: pack.doc.seo.title,
    seoDescription: pack.doc.seo.description,
  }
}

async function interview(w: World, agent = w.agent) {
  const started = await call(w, 'start_page_brief', { prompt: 'A winter blanket appeal for existing supporters.', reason: REASON }, agent)
  expect(started.state).toBe('interviewing')
  const read = call(w, 'get_page_brief', { brief_id: started.id }, agent)
  expect(read.id).toBe(started.id)
  const planned = await call(w, 'answer_page_brief', { brief_id: started.id, question_id: 'audience', chip: 'Existing supporters', reason: REASON }, agent)
  expect(planned.state).toBe('planned')
  return started.id as string
}

async function plannedBrief(w: World, agent = w.agent) {
  const started = await call(w, 'start_page_brief', { prompt: 'A winter blanket appeal for existing supporters.', reason: REASON }, agent)
  expect(started.state).toBe('planned')
  return started.id as string
}

describe('page briefs on MCP use the same gate and the same undo as doing it by hand', () => {
  it('start and answer are exempt, get is a page.edit read, and build is a draft like create_page', () => {
    for (const name of ['start_page_brief', 'answer_page_brief'] as const) {
      const op = OPERATION_BY_NAME.get(name)!
      expect(operationRight(op), name).toBe('page.edit')
      expect(op.undo?.kind, name).toBe('exempt')
      expect(op.action, name).toBe('create_page')
    }
    const read = OPERATION_BY_NAME.get('get_page_brief')!
    expect(read.level).toBe('read')
    expect(operationRight(read)).toBe('page.edit')
    expect(read.undo).toBeUndefined()
    const build = OPERATION_BY_NAME.get('build_page_brief')!
    expect(build.undo?.kind).toBe('draft')
    expect(build.action).toBe('create_page')
    const guiOnly = new Set(GUI_ONLY_OPERATIONS.map((o) => o.name))
    for (const name of ['start_page_brief', 'get_page_brief', 'answer_page_brief', 'build_page_brief']) {
      expect(guiOnly.has(name), name).toBe(false)
    }
  })

  it('a publisher token runs the interview and builds the same draft page as a publisher session', async () => {
    const w = await world()
    enableAi(w, [QUESTION, PLAN, QUESTION, PLAN])
    const publisher = addToken(w, { name: 'Publisher briefs', access: 'draft', ownerUserId: w.publisher.id })

    const tokenBrief = await interview(w, publisher.agent)
    const tokenBuilt = await call(w, 'build_page_brief', { brief_id: tokenBrief, save_as_template: true, reason: REASON }, publisher.agent)
    expect(tokenBuilt.pageId).toMatch(/^pg_/)
    expect(tokenBuilt.changeId).toMatch(/^chg_/)
    expect(tokenBuilt.templateId ?? null).toBeNull()

    const sessionStarted = await invoke(w.ctx, guiPrincipal(w.publisher), 'start_page_brief', { prompt: 'A winter blanket appeal for existing supporters.' }) as { id: string; state: string }
    expect(sessionStarted.state).toBe('interviewing')
    const sessionPlanned = await invoke(w.ctx, guiPrincipal(w.publisher), 'answer_page_brief', { brief_id: sessionStarted.id, questionId: 'audience', chip: 'Existing supporters' }) as { state: string }
    expect(sessionPlanned.state).toBe('planned')
    const sessionBuilt = await invoke(w.ctx, guiPrincipal(w.publisher), 'build_page_brief', { brief_id: sessionStarted.id, saveAsTemplate: true }) as { pageId: string; templateId?: string | null; changeId?: string }
    expect(sessionBuilt.changeId).toBeUndefined()
    expect(sessionBuilt.templateId ?? null).toBeNull()
    expect(pageShape(w, tokenBuilt.pageId)).toEqual(pageShape(w, sessionBuilt.pageId))
  })

  it('an admin token saves a page type and a content change; a session saves the type and no change', async () => {
    const w = await world()
    enableAi(w, [PLAN, PLAN])
    const tokenBrief = await plannedBrief(w)
    const tokenBuilt = await call(w, 'build_page_brief', { brief_id: tokenBrief, save_as_template: true, reason: REASON })
    expect(tokenBuilt.templateId).toMatch(/^tpl_/)
    expect(tokenBuilt.changeId).toMatch(/^chg_/)

    const sessionStarted = await invoke(w.ctx, guiPrincipal(w.admin), 'start_page_brief', { prompt: 'A winter blanket appeal for existing supporters.' }) as { id: string }
    const sessionBuilt = await invoke(w.ctx, guiPrincipal(w.admin), 'build_page_brief', { brief_id: sessionStarted.id, saveAsTemplate: true }) as { pageId: string; templateId: string; changeId?: string }
    expect(sessionBuilt.templateId).toMatch(/^tpl_/)
    expect(sessionBuilt.changeId).toBeUndefined()
    expect(pageShape(w, tokenBuilt.pageId).types).toEqual(pageShape(w, sessionBuilt.pageId).types)
  })

  it('denies a role-none token with the same error a role-none session gets', async () => {
    const w = await world()
    enableAi(w, [PLAN])
    // Memberships cannot store role none. A person with no content role cannot sign in, and a token for
    // them cannot open the site. The can() gate still sees the actor both surfaces pass in.
    const publisher = addToken(w, { name: 'Publisher briefs', access: 'draft', ownerUserId: w.publisher.id })
    const noneAgent = { ...publisher.agent, actor: { ...publisher.agent.actor, role: 'none' as const, isOperator: false } }
    const session = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const tokenErr = await (async () => {
      try {
        await call(w, 'start_page_brief', { prompt: 'A winter blanket appeal.', reason: REASON }, noneAgent)
      } catch (e) {
        return e
      }
      return null
    })()
    const sessionErr = await (async () => {
      try {
        await invoke(w.ctx, guiPrincipal(session), 'start_page_brief', { prompt: 'A winter blanket appeal.' })
      } catch (e) {
        return e
      }
      return null
    })()
    expect(tokenErr).toBeInstanceOf(AppError)
    expect(sessionErr).toBeInstanceOf(AppError)
    expect((tokenErr as AppError).code).toBe('forbidden')
    expect((tokenErr as AppError).code).toBe((sessionErr as AppError).code)
    expect((tokenErr as AppError).message).toBe((sessionErr as AppError).message)
    expect((tokenErr as AppError).message).toBe(DENIED)
    expect(await code(() => call(w, 'build_page_brief', { brief_id: 'pbr_missing', reason: REASON }, noneAgent))).toBe('forbidden')
    expect(await code(() => invoke(w.ctx, guiPrincipal(session), 'build_page_brief', { brief_id: 'pbr_missing' }))).toBe('forbidden')
    expect(w.ctx.db.select().from(pages).all().filter((p) => p.title === 'Winter blanket appeal')).toHaveLength(0)
  })

  it('undo and discard of a built page match create_page, and the type matches define_page_type', async () => {
    const w = await world()
    enableAi(w, [SIMPLE, SIMPLE, SIMPLE, SIMPLE])

    const briefId = await plannedBrief(w)
    const kept = SIMPLE.plan.sections
    const built = await call(w, 'build_page_brief', { brief_id: briefId, save_as_template: true, sections: kept, reason: REASON })
    const hand = call(w, 'create_page', { title: 'Hand appeal', page_type: 'standard', sections: [{ type: 'RichText', props: { content: RICH } }], reason: REASON })
    call(w, 'publish_change', { change_id: built.changeId })
    call(w, 'publish_change', { change_id: hand.change.id })
    await drain(w)
    expect(call(w, 'get_page', { page_id: built.pageId }).page.is_live).toBe(true)
    expect(call(w, 'get_page', { page_id: hand.result.page_id }).page.is_live).toBe(true)

    const briefUndo = await call(w, 'undo_change', { change_id: built.changeId, reason: 'Take the brief page down.' })
    const handUndo = await call(w, 'undo_change', { change_id: hand.change.id, reason: 'Take the hand page down.' })
    expect(briefUndo.result.pages_taken_offline).toEqual(['Volunteer evening'])
    expect(handUndo.result.pages_taken_offline).toEqual(['Hand appeal'])
    expect(briefUndo.result.undone).toBe(handUndo.result.undone)
    await drain(w)
    for (const id of [built.pageId, hand.result.page_id]) {
      expect(call(w, 'get_page', { page_id: id }).page.is_live).toBe(false)
      expect(w.ctx.db.select().from(pages).where(eq(pages.id, id)).get()?.deletedAt ?? null).toBeNull()
    }

    const typeId = built.templateId as string
    call(w, 'publish_page_type', { id: typeId, reason: REASON })
    const defined = call(w, 'define_page_type', {
      key: 'hand-appeal',
      rules: { label: 'Hand appeal', allowed_blocks: ['RichText', 'Hero'], required_blocks: [], starting_blocks: [] },
      reason: REASON,
    }) as { id: string }
    call(w, 'publish_page_type', { id: defined.id, reason: REASON })
    await drain(w)
    const briefType = listTemplates(w.ctx).find((t) => t.id === typeId)!
    const handType = listTemplates(w.ctx).find((t) => t.id === defined.id)!
    expect(briefType.publishedVersionId).toBeTruthy()
    expect(handType.publishedVersionId).toBeTruthy()
    const snaps = w.ctx.db
      .select()
      .from(changes)
      .all()
      .filter((r) => r.kind === 'snapshot' && (r.snapshot as { op?: string }).op === 'publish_page_type')
    const briefSnap = snaps.find((r) => JSON.stringify(r.snapshot).includes(typeId))!
    const handSnap = snaps.find((r) => JSON.stringify(r.snapshot).includes(defined.id))!
    await call(w, 'undo_change', { change_id: briefSnap.id, reason: 'Unpublish the brief type.' })
    await call(w, 'undo_change', { change_id: handSnap.id, reason: 'Unpublish the hand type.' })
    await drain(w)
    expect(listTemplates(w.ctx).find((t) => t.id === typeId)!.publishedVersionId).toBeNull()
    expect(listTemplates(w.ctx).find((t) => t.id === defined.id)!.publishedVersionId).toBeNull()
    expect(call(w, 'get_page', { page_id: built.pageId }).page.is_live).toBe(false)

    const again = await plannedBrief(w)
    const second = await call(w, 'build_page_brief', { brief_id: again, save_as_template: true, sections: kept, reason: REASON })
    call(w, 'publish_change', { change_id: second.changeId })
    await drain(w)
    call(w, 'publish_page_type', { id: second.templateId, reason: REASON })
    await drain(w)
    const liveType = listTemplates(w.ctx).find((t) => t.id === second.templateId)!.publishedVersionId
    await call(w, 'undo_change', { change_id: second.changeId, reason: 'Take only the page down.' })
    await drain(w)
    expect(call(w, 'get_page', { page_id: second.pageId }).page.is_live).toBe(false)
    expect(listTemplates(w.ctx).find((t) => t.id === second.templateId)!.publishedVersionId).toBe(liveType)

    const openBrief = await plannedBrief(w)
    const open = await call(w, 'build_page_brief', { brief_id: openBrief, save_as_template: true, sections: kept, reason: REASON })
    const openHand = call(w, 'create_page', { title: 'Open hand', page_type: 'standard', sections: [{ type: 'RichText', props: { content: RICH } }], reason: REASON })
    call(w, 'discard_change', { change_id: open.changeId, reason: 'Throw the brief page away.' })
    call(w, 'discard_change', { change_id: openHand.change.id, reason: 'Throw the hand page away.' })
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, open.pageId)).get()?.deletedAt).toBeTruthy()
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, openHand.result.page_id)).get()?.deletedAt).toBeTruthy()
    expect(listTemplates(w.ctx).find((t) => t.id === open.templateId)).toBeTruthy()
    expect(await code(() => call(w, 'get_page', { page_id: open.pageId }))).toBe('not_found')
    expect(await code(() => call(w, 'get_page', { page_id: openHand.result.page_id }))).toBe('not_found')
  })

  it('a later publish blocks undo of the brief page the same way it blocks undo of create_page', async () => {
    const w = await world()
    enableAi(w, [SIMPLE])
    const briefId = await plannedBrief(w)
    const built = await call(w, 'build_page_brief', { brief_id: briefId, sections: SIMPLE.plan.sections, reason: REASON })
    const hand = call(w, 'create_page', { title: 'Later hand', page_type: 'standard', sections: [{ type: 'RichText', props: { content: RICH } }], reason: REASON })
    call(w, 'publish_change', { change_id: built.changeId })
    call(w, 'publish_change', { change_id: hand.change.id })
    await drain(w)
    const briefEdit = call(w, 'set_page_details', { page_id: built.pageId, seo_description: 'A later edit.', reason: REASON })
    const handEdit = call(w, 'set_page_details', { page_id: hand.result.page_id, seo_description: 'A later edit.', reason: REASON })
    call(w, 'publish_change', { change_id: briefEdit.change.id })
    call(w, 'publish_change', { change_id: handEdit.change.id })
    await drain(w)
    expect(await code(() => call(w, 'undo_change', { change_id: built.changeId, reason: 'Too late.' }))).toBe('conflict')
    expect(await code(() => call(w, 'undo_change', { change_id: hand.change.id, reason: 'Too late.' }))).toBe('conflict')
    expect(call(w, 'get_page', { page_id: built.pageId }).page.is_live).toBe(true)
    expect(call(w, 'get_page', { page_id: hand.result.page_id }).page.is_live).toBe(true)
  })

  it('a manage_brand deny refuses the type before any page is created, same as define_page_type', async () => {
    const w = await world([{ label: 'No page types', actions: ['manage_brand'], result: 'deny' }])
    enableAi(w, [PLAN])
    const before = w.ctx.db.select().from(pages).all().length
    const types = listTemplates(w.ctx).length
    const briefId = await plannedBrief(w)
    expect(await code(() => call(w, 'define_page_type', { key: 'blocked', rules: { label: 'Blocked', allowed_blocks: ['RichText'] }, reason: REASON }))).toBe('rule_denied')
    expect(await code(() => call(w, 'build_page_brief', { brief_id: briefId, save_as_template: true, reason: REASON }))).toBe('rule_denied')
    expect(w.ctx.db.select().from(pages).all()).toHaveLength(before)
    expect(listTemplates(w.ctx)).toHaveLength(types)
  })
})
