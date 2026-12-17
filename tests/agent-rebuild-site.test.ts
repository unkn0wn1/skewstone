// rebuild_site queues the same publish job a settings save queues, then the worker writes a new release.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { agentCalls, auditEvents, jobs, pages, releases } from '../server/db/schema'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { AppError } from '../server/services/errors'
import { applyPageOps } from '../server/services/pages'
import { currentRelease } from '../server/services/publish'
import { addToken, callOperation, drain, world } from './agent-helpers'
import { setup } from './helpers'

const REASON = 'A server release changed how pages render.'

function requestJobs(ctx: ReturnType<typeof setup>['ctx']) {
  return ctx.db
    .select()
    .from(jobs)
    .all()
    .filter((job) => (job.payload as { rebuild?: string }).rebuild === 'request')
}

describe('rebuild_site', () => {
  it('queues a rebuild, and the publish job writes a new release of the live pages', async () => {
    const w = await world()
    const page = w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!
    applyPageOps(w.ctx, w.editor, w.pageId, page.draftRevision, [{ op: 'set_seo', description: 'Still a draft' }])
    const drafted = w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!
    expect(drafted.draftVersionId).not.toBe(drafted.publishedVersionId)
    const previous = currentRelease(w.ctx)!

    const queued = callOperation(w.ctx, w.agent, 'rebuild_site', { reason: REASON }) as { rebuilding: boolean }
    expect(queued).toEqual({ rebuilding: true })
    expect(callOperation(w.ctx, w.agent, 'rebuild_site', { reason: REASON })).toEqual({ rebuilding: false })
    const waiting = requestJobs(w.ctx).filter((job) => job.state === 'queued')
    expect(waiting).toHaveLength(1)
    expect(waiting[0]!.createdBy).toBe(w.admin.id)
    expect(waiting[0]!.payload).toEqual({ rebuild: 'request' })

    await drain(w)

    const draftedAfter = w.ctx.db.select().from(pages).where(eq(pages.id, w.pageId)).get()!
    expect(draftedAfter.draftVersionId).toBe(drafted.draftVersionId)
    expect(draftedAfter.publishedVersionId).toBe(page.publishedVersionId)
    const live = currentRelease(w.ctx)!
    expect(live.id).not.toBe(previous.id)
    expect(live.kind).toBe('full_render')
    expect(live.manifest.pages[w.pageId]?.versionId).toBe(page.publishedVersionId)
    expect(live.manifest.pages[w.pageId]?.path).toBe(page.publishedPath)
    expect(w.ctx.db.select().from(releases).where(eq(releases.id, previous.id)).get()?.state).toBe('superseded')
    const rebuilt = w.ctx.db.select().from(auditEvents).all().find((event) => event.action === 'site.rebuilt')
    expect(rebuilt?.details).toEqual({ reason: 'request' })
    expect(rebuilt?.actorType).toBe('system')
  })

  it('refuses a site that has never been published, and does not spend a publish', () => {
    const s = setup()
    const agent = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.admin, { name: 'Admin rebuild', access: 'draft', rules: [] }).secret, null)
    expect(() => callOperation(s.ctx, agent, 'rebuild_site', { reason: REASON })).toThrow(AppError)
    try {
      callOperation(s.ctx, agent, 'rebuild_site', { reason: REASON })
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('invalid_state')
      expect((error as AppError).message).toBe('This site has never been published, so there is nothing to re-render.')
    }
    expect(requestJobs(s.ctx)).toEqual([])
    expect(s.ctx.db.select().from(agentCalls).all().map((row) => row.kind).sort()).toEqual(['write', 'write'])
  })

  it('refuses a publisher, on a token and in the builder', async () => {
    const w = await world()
    const publisher = authenticateAgent(w.ctx, createAgentToken(w.ctx, w.publisher, { name: 'Publisher rebuild', access: 'draft', rules: [] }).secret, null)
    expect(() => callOperation(w.ctx, publisher, 'rebuild_site', { reason: REASON })).toThrow(AppError)
    try {
      callOperation(w.ctx, publisher, 'rebuild_site', { reason: REASON })
    } catch (error) {
      expect((error as AppError).code).toBe('forbidden')
    }
    expect(() => invoke(w.ctx, guiPrincipal(w.publisher), 'rebuild_site', { reason: REASON })).toThrow(AppError)
    try {
      invoke(w.ctx, guiPrincipal(w.publisher), 'rebuild_site', { reason: REASON })
    } catch (error) {
      expect((error as AppError).code).toBe('forbidden')
    }
    expect(requestJobs(w.ctx)).toEqual([])
  })

  it('counts a queued rebuild against the publish budget', async () => {
    const w = await world()
    const slow = addToken(w, { name: 'One rebuild', access: 'draft', limits: { publishPerHour: 1, publishPerDay: 30 } })
    expect(callOperation(w.ctx, slow.agent, 'rebuild_site', { reason: REASON })).toEqual({ rebuilding: true })
    try {
      callOperation(w.ctx, slow.agent, 'rebuild_site', { reason: REASON })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('rate_limited')
      expect((error as AppError).message).toContain('1 publishes an hour')
    }
    expect(requestJobs(w.ctx).filter((job) => job.state === 'queued')).toHaveLength(1)
  })
})
