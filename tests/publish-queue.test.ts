import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { jobs, notifications, pages, releases, reviews } from '../server/db/schema'
import { AppError } from '../server/services/errors'
import { runJobsOnce } from '../server/services/jobs'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { createPublishHandler } from '../server/services/publish'
import { publishPage } from '../server/services/publish-now'
import { takeCall } from '../server/services/agent/limits'
import { PUBLISH_HARD_CEILING_PER_HOUR } from '../server/services/agent/token-limits'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { createSitePart } from '../server/services/site-parts'
import { addToken, callOperation, drain, world } from './agent-helpers'
import { EMB, IMG, setup } from './helpers'

const handlers = { publish: createPublishHandler(), send_email: { run: () => ({ skipped: true }) }, purge_cache: { run: () => ({ skipped: true }) } }
const REASON = 'Testing the publish queue'

function campaign(s: ReturnType<typeof setup>, title: string) {
  const { page } = createPage(s.ctx, s.editor, { title, template: 'campaign' })
  const r = applyPageOps(s.ctx, s.editor, page.id, 0, [{ op: 'add_block', block: { type: 'Hero', props: { heading: title, image: IMG } } }])
  return { page, revision: r.revision, heroId: r.doc.blocks[0]!.id }
}

function ready(s: ReturnType<typeof setup>, title: string) {
  const { page, revision, heroId } = campaign(s, title)
  applyPageOps(s.ctx, s.editor, page.id, revision, [
    { op: 'add_block', block: { type: 'DonationEmbed', props: { embed: EMB } } },
    { op: 'update_props', blockId: heroId, props: { image: IMG } },
  ])
  return getPage(s.ctx, page.id).page
}

async function drainAll(ctx: ReturnType<typeof setup>['ctx'], extra = handlers) {
  for (let i = 0; i < 20; i++) if ((await runJobsOnce(ctx, extra)) === 0) return
}

function livePublishes(ctx: ReturnType<typeof setup>['ctx']) {
  return ctx.db.select().from(releases).where(eq(releases.kind, 'publish')).all().filter((row) => row.state === 'live' || row.state === 'superseded')
}

describe('merged publishes', () => {
  it('puts several queued publishes live as one rebuild, each change once', async () => {
    const s = setup()
    const a = ready(s, 'Alpha')
    const b = ready(s, 'Beta')
    const first = publishPage(s.ctx, s.admin2, a.id)
    const second = publishPage(s.ctx, s.admin2, b.id)
    expect(first.status).toBe('publishing')
    expect(second.status).toMatch(/queued|publishing/)
    const before = livePublishes(s.ctx).length
    await drainAll(s.ctx)
    expect(livePublishes(s.ctx).length).toBe(before + 1)
    expect(getPage(s.ctx, a.id).page.workflowState).toBe('published')
    expect(getPage(s.ctx, b.id).page.workflowState).toBe('published')
    expect(s.ctx.db.select().from(reviews).all().filter((row) => row.state === 'published')).toHaveLength(2)
    expect(s.ctx.db.select().from(jobs).where(eq(jobs.id, first.jobId)).get()?.state).toBe('done')
    expect(s.ctx.db.select().from(jobs).where(eq(jobs.id, second.jobId)).get()?.state).toBe('done')
  })

  it('lets a publish that arrives mid-run wait and go out on the next rebuild', async () => {
    const s = setup()
    const a = ready(s, 'Alpha')
    const b = ready(s, 'Beta')
    let started = 0
    let second: ReturnType<typeof publishPage> | undefined
    const writer = {
      writeRelease() {
        started += 1
        if (started === 1) second = publishPage(s.ctx, s.admin2, b.id)
      },
      switchCurrent() {},
    }
    const first = publishPage(s.ctx, s.admin2, a.id)
    await runJobsOnce(s.ctx, { ...handlers, publish: createPublishHandler(writer) })
    expect(started).toBe(1)
    expect(second?.status).toBe('queued')
    expect(second?.message).toMatch(/Queued: goes live after the publish in progress/)
    expect(getPage(s.ctx, a.id).page.workflowState).toBe('published')
    expect(getPage(s.ctx, b.id).page.workflowState).toBe('approved')
    expect(s.ctx.db.select().from(jobs).where(eq(jobs.id, first.jobId)).get()?.state).toBe('done')
    await drainAll(s.ctx, { ...handlers, publish: createPublishHandler(writer) })
    expect(getPage(s.ctx, b.id).page.workflowState).toBe('published')
    expect(started).toBe(2)
  })

  it('still refuses a change whose check fails, before anything is queued', async () => {
    const s = setup()
    const { page } = campaign(s, 'Broken')
    try {
      publishPage(s.ctx, s.admin2, page.id)
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('validation_failed')
    }
    expect(getPage(s.ctx, page.id).page.workflowState).not.toBe('approved')
  })

  it('sends one live notification per person for a merged batch', async () => {
    const s = setup()
    const a = ready(s, 'Alpha')
    const b = ready(s, 'Beta')
    publishPage(s.ctx, s.admin2, a.id)
    publishPage(s.ctx, s.admin2, b.id)
    await drainAll(s.ctx)
    const notes = s.ctx.db.select().from(notifications).all().filter((row) => row.kind === 'published' && row.userId === s.admin2.id)
    expect(notes).toHaveLength(1)
    expect(notes[0]!.message).toMatch(/These are live/)
    expect(notes[0]!.message).toMatch(/Alpha/)
    expect(notes[0]!.message).toMatch(/Beta/)
  })
})

describe('publish replies and limits', () => {
  it('returns queued, publishing or live with a job id', async () => {
    const w = await world()
    const edited = callOperation(w.ctx, w.agent, 'edit_text', { find: 'Events', replace: 'Our events', path: '/events', reason: REASON }) as { change: { id: string } }
    const reply = callOperation(w.ctx, w.agent, 'publish_change', { change_id: edited.change.id }) as { result: { status: string; job_id: string; message: string; check: string } }
    expect(['queued', 'publishing', 'live']).toContain(reply.result.status)
    expect(reply.result.job_id).toMatch(/^job_/)
    expect(reply.result.message.length).toBeGreaterThan(0)
    expect(reply.result.check).toBe('get_change')
    await drain(w)
    const live = callOperation(w.ctx, w.agent, 'get_change', { change_id: edited.change.id }) as { change: { publish_status?: string; status: string } }
    expect(live.change.status).toBe('published')
    expect(live.change.publish_status).toBe('live')
  })

  it('raises one volume alert per token per hour and never refuses ordinary volume', async () => {
    const w = await world()
    const token = addToken(w, { name: 'Busy', access: 'draft', limits: { publishPerHour: 1 } }).agent.token
    takeCall(w.ctx, token, 'publish')
    takeCall(w.ctx, token, 'publish')
    takeCall(w.ctx, token, 'publish')
    const alerts = w.ctx.db.select().from(notifications).all().filter((row) => row.kind === 'agent_publish_volume' && row.targetId === token.id)
    const people = new Set(alerts.map((row) => row.userId))
    expect(people.size).toBe(alerts.length)
    expect(alerts.length).toBeGreaterThan(0)
    expect(alerts[0]!.message).toMatch(/Busy/)
    expect(alerts[0]!.message).toMatch(/Revoke/)
    takeCall(w.ctx, token, 'publish')
    expect(w.ctx.db.select().from(notifications).all().filter((row) => row.kind === 'agent_publish_volume' && row.targetId === token.id)).toHaveLength(alerts.length)
  })

  it('refuses only at the server ceiling, and says so plainly', async () => {
    const w = await world()
    const token = addToken(w, { name: 'Ceiling', access: 'draft', limits: { publishPerHour: 30 } }).agent.token
    for (let i = 0; i < PUBLISH_HARD_CEILING_PER_HOUR; i++) takeCall(w.ctx, token, 'publish')
    try {
      takeCall(w.ctx, token, 'publish')
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('rate_limited')
      expect((error as AppError).message).toMatch(/server ceiling/)
    }
  })

  it('publishes several changes together through MCP and the GUI', async () => {
    const w = await world()
    createSitePart(w.ctx, 'banner', 'main', 'Banner')
    const other = addToken(w, { name: 'Other', access: 'draft' })
    const a = callOperation(w.ctx, w.agent, 'edit_text', { find: 'Events', replace: 'Our events', path: '/events', reason: REASON }) as { change: { id: string } }
    const b = callOperation(w.ctx, other.agent, 'set_banner', { message: 'Hello', reason: REASON }) as { change: { id: string } }
    const mcp = callOperation(w.ctx, w.agent, 'publish_changes', { change_ids: [a.change.id], reason: REASON }) as { status: string; job_id: string; change_ids: string[]; message: string; check: string }
    expect(mcp.change_ids).toEqual([a.change.id])
    expect(['queued', 'publishing', 'live']).toContain(mcp.status)
    expect(mcp.job_id).toMatch(/^job_/)
    expect(mcp.check).toBe('get_change')
    const gui = invoke(w.ctx, guiPrincipal(w.admin), 'publish_changes', { change_ids: [b.change.id] }) as { status: string; change_ids: string[] }
    expect(gui.change_ids).toEqual([b.change.id])
    expect(['queued', 'publishing', 'live']).toContain(gui.status)
    await drain(w)
    expect((callOperation(w.ctx, w.agent, 'get_change', { change_id: a.change.id }) as { change: { status: string } }).change.status).toBe('published')
    expect((callOperation(w.ctx, other.agent, 'get_change', { change_id: b.change.id }) as { change: { status: string } }).change.status).toBe('published')
  })

  it('lets an admin publish two open changes together from the GUI', async () => {
    const w = await world()
    createSitePart(w.ctx, 'banner', 'main', 'Banner')
    const other = addToken(w, { name: 'Other', access: 'draft' })
    const a = callOperation(w.ctx, w.agent, 'edit_text', { find: 'Events', replace: 'Our events', path: '/events', reason: REASON }) as { change: { id: string } }
    const b = callOperation(w.ctx, other.agent, 'set_banner', { message: 'Hello', reason: REASON }) as { change: { id: string } }
    const gui = invoke(w.ctx, guiPrincipal(w.admin), 'publish_changes', { change_ids: [a.change.id, b.change.id] }) as { status: string; change_ids: string[]; job_id: string }
    expect(gui.change_ids).toEqual([a.change.id, b.change.id])
    expect(['queued', 'publishing', 'live']).toContain(gui.status)
    expect(gui.job_id).toMatch(/^job_/)
    await drain(w)
    expect((callOperation(w.ctx, w.agent, 'get_change', { change_id: a.change.id }) as { change: { status: string } }).change.status).toBe('published')
    expect((callOperation(w.ctx, other.agent, 'get_change', { change_id: b.change.id }) as { change: { status: string } }).change.status).toBe('published')
  })
})
