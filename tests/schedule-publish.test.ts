import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { jobs, pages, schedules, sites } from '../server/db/schema'
import { runInChangeAs } from '../server/services/agent/changes'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { runJobsOnce, type JobHandlers } from '../server/services/jobs'
import { removeMember } from '../server/services/multisite/sites'
import { applyPageOps, binPage, createPage, getPage } from '../server/services/pages'
import { createPublishHandler, currentRelease, rollbackSite } from '../server/services/publish'
import { publishPage } from '../server/services/publish-now'
import { readLastPublishedAt } from '../server/repos/install-sites'
import { createFireScheduleHandler } from '../server/services/schedules/fire'
import { updateSettings } from '../server/services/settings'
import { updateUser } from '../server/services/users'
import { readSettings, settingsPatchObject } from '../shared/settings'
import { newId } from '../shared/ids'
import { PENDING_SCHEDULES_PER_SITE } from '../shared/budgets'
import { setup, IMG } from './helpers'

const REASON = 'Set the launch time.'
const AT = '2026-11-17T02:00'

const handlers: JobHandlers = {
  publish: createPublishHandler(),
  fire_schedule: createFireScheduleHandler(),
  send_email: { run: () => ({ skipped: true }) },
  purge_cache: { run: () => ({ skipped: true }) },
}

async function drain(ctx: ReturnType<typeof setup>['ctx'], lanes?: ('publish' | 'media' | 'light')[]) {
  for (let i = 0; i < 8; i++) if ((await runJobsOnce(ctx, handlers, lanes)) === 0) return
}

function codeOf(fn: () => unknown): string {
  try {
    fn()
    return 'ok'
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
}

function quote(text: string) {
  return [{ op: 'add_block' as const, block: { type: 'Quote', props: { text, attribution: 'A volunteer' } } }]
}

function draft(s: ReturnType<typeof setup>, title = 'Launch', text = 'Hello') {
  const page = createPage(s.ctx, s.publisher, { title, template: 'standard' }).page
  applyPageOps(s.ctx, s.publisher, page.id, 0, quote(text))
  return page
}

function schedule(s: ReturnType<typeof setup>, pageId: string, at = AT, extra: Record<string, unknown> = {}) {
  return invoke(s.ctx, guiPrincipal(s.publisher), 'schedule_page_publish', { page_id: pageId, at, reason: REASON, ...extra }) as {
    schedule: { schedule_id: string; status: string; at: string; timezone: string }
    replaced_id: string | null
  }
}

function row(s: ReturnType<typeof setup>, id: string) {
  return s.ctx.db.select().from(schedules).where(eq(schedules.id, id)).get()!
}

function fireJobs(s: ReturnType<typeof setup>) {
  return s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'fire_schedule')).all()
}

describe('scheduled publish', () => {
  it('schedules a draft, replaces the previous time, and refuses the lead, the horizon and the cap', () => {
    const s = setup()
    const page = draft(s)
    const first = schedule(s, page.id)
    expect(first.schedule.status).toBe('scheduled')
    expect(first.schedule.timezone).toBe('UTC')
    expect(first.schedule.at).toBe(AT)
    expect(getPage(s.ctx, page.id).page.workflowState).not.toBe('approved')
    const second = schedule(s, page.id, '2026-11-17T04:00')
    expect(second.replaced_id).toBe(first.schedule.schedule_id)
    expect(row(s, first.schedule.schedule_id).status).toBe('replaced')
    expect(codeOf(() => schedule(s, page.id, '2026-11-17T00:00'))).toBe('validation_failed')
    expect(codeOf(() => schedule(s, page.id, '2027-12-01T00:00'))).toBe('validation_failed')
    for (let i = 0; i < PENDING_SCHEDULES_PER_SITE; i++) {
      s.ctx.db.insert(schedules).values({
        id: newId('schedule', s.clock.t + i),
        siteId: s.ctx.siteId,
        kind: 'publish_page',
        pageId: `pg_cap_${i}`,
        runAt: '2026-12-01T00:00:00.000Z',
        status: 'scheduled',
        jobId: null,
        createdBy: s.admin.id,
        tokenId: null,
        note: null,
        overrideReason: null,
        redirectTo: null,
        draftRevision: 0,
        result: null,
        createdAt: s.clock.now().toISOString(),
        finishedAt: null,
      }).run()
    }
    expect(codeOf(() => schedule(s, draft(s, 'Another').id, '2026-11-18T09:00'))).toBe('invalid_state')
  })

  it('keeps one pending schedule of each kind per page', () => {
    const s = setup()
    const unique = draft(s, 'Unique')
    schedule(s, unique.id, '2026-11-18T10:00')
    expect(() =>
      s.ctx.db.insert(schedules).values({
        id: newId('schedule', s.clock.t + 9_000),
        siteId: s.ctx.siteId,
        kind: 'publish_page',
        pageId: unique.id,
        runAt: '2026-12-01T00:00:00.000Z',
        status: 'scheduled',
        jobId: null,
        createdBy: s.admin.id,
        tokenId: null,
        note: null,
        overrideReason: null,
        redirectTo: null,
        draftRevision: 0,
        result: null,
        createdAt: s.clock.now().toISOString(),
        finishedAt: null,
      }).run(),
    ).toThrow()
  })

  it('publishes the draft as edited after scheduling, and a late clock still fires', async () => {
    const s = setup()
    const page = draft(s, 'Launch', 'First')
    const made = schedule(s, page.id)
    const edited = applyPageOps(s.ctx, s.publisher, page.id, getPage(s.ctx, page.id).revision, [
      { op: 'update_props', blockId: getPage(s.ctx, page.id).doc.blocks[0]!.id, props: { text: 'Later' } },
    ])
    expect(edited.revision).toBeGreaterThan(0)
    s.clock.advance(3 * 24 * 60 * 60 * 1000)
    await drain(s.ctx)
    expect(row(s, made.schedule.schedule_id).status).toBe('done')
    expect(getPage(s.ctx, page.id).doc.blocks[0]!.props).toMatchObject({ text: 'Later' })
    expect(getPage(s.ctx, page.id).page.publishedVersionId).toBeTruthy()
    expect(readLastPublishedAt(s.install, s.ctx.siteId)).toBe(s.ctx.now().toISOString())
  })

  it('skips a draft that already matches live, a binned page the job still holds, and a person who lost access', async () => {
    const s = setup()
    const live = draft(s, 'Live')
    publishPage(s.ctx, s.publisher, live.id)
    await drain(s.ctx, ['publish'])
    const same = schedule(s, live.id)
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx, ['light'])
    expect(row(s, same.schedule.schedule_id).status).toBe('skipped')
    expect(row(s, same.schedule.schedule_id).result).toMatchObject({ reason: 'already_live' })

    const gone = draft(s, 'Gone')
    const pending = schedule(s, gone.id, '2026-11-17T05:00')
    s.ctx.db.update(pages).set({ deletedAt: s.clock.now().toISOString() }).where(eq(pages.id, gone.id)).run()
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx, ['light'])
    expect(row(s, pending.schedule.schedule_id).result).toMatchObject({ reason: 'page_gone' })
  })

  it('skips when the person who scheduled it no longer has access', async () => {
    const s = setup()
    const page = draft(s, 'Left')
    const held = schedule(s, page.id)
    s.install.prepare('DELETE FROM memberships WHERE identity_id = ? AND site_id = ?').run(s.publisher.id, s.ctx.siteId)
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx, ['light'])
    expect(row(s, held.schedule.schedule_id).result).toMatchObject({ reason: 'no_longer_allowed' })
  })

  it('skips when the publisher was removed from the site and the membership keeps its role', async () => {
    const s = setup()
    const page = draft(s, 'Removed')
    const held = schedule(s, page.id)
    removeMember(s.install, s.ctx.siteId, s.publisher.id)
    const membership = s.install.prepare('SELECT role, status FROM memberships WHERE identity_id = ? AND site_id = ?').get(s.publisher.id, s.ctx.siteId) as { role: string; status: string }
    expect(membership).toEqual({ role: 'publisher', status: 'removed' })
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx, ['light'])
    expect(row(s, held.schedule.schedule_id).result).toMatchObject({ reason: 'no_longer_allowed' })
    expect(getPage(s.ctx, page.id).page.publishedVersionId).toBeNull()
  })

  it('skips when the person who scheduled it was deactivated', async () => {
    const s = setup()
    const page = draft(s, 'Deactivated')
    const held = schedule(s, page.id)
    updateUser(s.ctx, s.admin, s.publisher.id, { status: 'deactivated' })
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx, ['light'])
    expect(row(s, held.schedule.schedule_id).result).toMatchObject({ reason: 'no_longer_allowed' })
    expect(getPage(s.ctx, page.id).page.publishedVersionId).toBeNull()
  })

  it('publishes a path-only change, and still sends an open change when this page already matches live', async () => {
    const s = setup()
    const page = draft(s, 'Moved')
    publishPage(s.ctx, s.publisher, page.id)
    await drain(s.ctx, ['publish'])
    applyPageOps(s.ctx, s.publisher, page.id, getPage(s.ctx, page.id).revision, [{ op: 'set_meta', slug: 'moved-launch' }])
    expect(getPage(s.ctx, page.id).page.path).toBe('/moved-launch')
    expect(getPage(s.ctx, page.id).page.publishedPath).toBe('/moved')
    const moved = schedule(s, page.id)
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx)
    expect(row(s, moved.schedule.schedule_id).status).toBe('done')
    expect(getPage(s.ctx, page.id).page.path).toBe('/moved-launch')

    const live = draft(s, 'Held')
    const other = draft(s, 'Sibling', 'Before')
    publishPage(s.ctx, s.publisher, live.id)
    publishPage(s.ctx, s.publisher, other.id)
    await drain(s.ctx, ['publish'])
    runInChangeAs(s.ctx, { actor: s.publisher, token: null, sessionId: null }, { title: 'Sibling edit', reason: REASON }, (h) => {
      h.editPage(live.id, 'edit_page_details', [{ op: 'set_meta', title: 'Held' }])
      h.editPage(other.id, 'edit_sections', [{ op: 'update_props', blockId: getPage(s.ctx, other.id).doc.blocks[0]!.id, props: { text: 'After' } }])
    })
    expect(getPage(s.ctx, live.id).page.path).toBe(getPage(s.ctx, live.id).page.publishedPath)
    const held = schedule(s, live.id, '2026-11-17T08:00')
    s.clock.advance(6 * 60 * 60 * 1000)
    await drain(s.ctx)
    expect(row(s, held.schedule.schedule_id).status).toBe('done')
    expect(getPage(s.ctx, other.id).doc.blocks[0]!.props).toMatchObject({ text: 'After' })
    expect(getPage(s.ctx, other.id).page.publishedVersionId).toBe(getPage(s.ctx, other.id).page.draftVersionId)
  })

  it('cancels pending schedules when the page is binned, and cancel leaves the draft', () => {
    const s = setup()
    const page = draft(s)
    const made = schedule(s, page.id)
    invoke(s.ctx, guiPrincipal(s.publisher), 'cancel_page_schedule', { schedule_id: made.schedule.schedule_id, reason: 'The owner moved the date.' })
    expect(row(s, made.schedule.schedule_id).status).toBe('cancelled')
    expect(getPage(s.ctx, page.id).page.deletedAt).toBeNull()
    const again = schedule(s, page.id, '2026-11-17T06:00')
    binPage(s.ctx, s.publisher, page.id)
    expect(row(s, again.schedule.schedule_id).status).toBe('cancelled')
    expect(row(s, again.schedule.schedule_id).result).toMatchObject({ reason: 'page_binned' })
  })

  it('fails a blocking check once and does not retry', async () => {
    const s = setup()
    const page = createPage(s.ctx, s.publisher, { title: 'Appeal', template: 'campaign' }).page
    applyPageOps(s.ctx, s.publisher, page.id, 0, [{ op: 'add_block', block: { type: 'Hero', props: { heading: 'Keep them warm', image: IMG } } }])
    const made = schedule(s, page.id)
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx, ['light'])
    expect(row(s, made.schedule.schedule_id).status).toBe('failed')
    const job = fireJobs(s).find((item) => (item.payload as { scheduleId?: string }).scheduleId === made.schedule.schedule_id)
    expect(job?.state).toBe('done')
    expect(job?.attempts).toBe(0)
  })

  it('defers while the page is publishing, without using an attempt', async () => {
    const s = setup()
    const page = draft(s, 'Busy')
    const made = schedule(s, page.id)
    publishPage(s.ctx, s.publisher, page.id)
    s.clock.advance(3 * 60 * 60 * 1000)
    await runJobsOnce(s.ctx, handlers, ['light'])
    const waiting = fireJobs(s).find((item) => item.id === row(s, made.schedule.schedule_id).jobId)
    expect(waiting?.state).toBe('queued')
    expect(waiting?.attempts).toBe(0)
    expect(new Date(waiting!.runAt).getTime() - s.clock.t).toBe(30_000)
    expect(row(s, made.schedule.schedule_id).status).toBe('scheduled')
  })

  it('defers an archived site and fires once the site is active again', async () => {
    const s = setup()
    const later = draft(s, 'Parked')
    const parked = schedule(s, later.id, '2026-11-17T09:00')
    s.install.prepare("UPDATE sites SET status = 'archived' WHERE id = ?").run(s.ctx.siteId)
    s.clock.advance(10 * 60 * 60 * 1000)
    await runJobsOnce(s.ctx, handlers, ['light'])
    const held = fireJobs(s).find((item) => item.id === row(s, parked.schedule.schedule_id).jobId)
    expect(held?.attempts).toBe(0)
    expect(held?.state).toBe('queued')
    expect(new Date(held!.runAt).getTime() - s.clock.t).toBe(15 * 60_000)
    s.install.prepare("UPDATE sites SET status = 'active' WHERE id = ?").run(s.ctx.siteId)
    s.clock.advance(15 * 60_000)
    await drain(s.ctx)
    expect(row(s, parked.schedule.schedule_id).status).toBe('done')
  })

  it('takes a live page offline at the time, with the redirect, and refuses a system page', async () => {
    const s = setup()
    const page = draft(s, 'Old')
    publishPage(s.ctx, s.publisher, page.id)
    await drain(s.ctx, ['publish'])
    invoke(s.ctx, guiPrincipal(s.publisher), 'schedule_page_unpublish', { page_id: page.id, at: AT, redirect_to: '/news', reason: REASON })
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx)
    expect(getPage(s.ctx, page.id).page.publishedVersionId).toBeNull()
    const queued = s.ctx.db.select().from(jobs).all().find((job) => (job.payload as { redirectTo?: string }).redirectTo === '/news')
    expect(queued?.payload).toMatchObject({ redirectTo: '/news' })

    const system = draft(s, 'Home')
    publishPage(s.ctx, s.publisher, system.id)
    await drain(s.ctx, ['publish'])
    s.ctx.db.update(pages).set({ isSystem: true }).where(eq(pages.id, system.id)).run()
    expect(codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'schedule_page_unpublish', { page_id: system.id, at: '2026-11-17T10:00', reason: REASON }))).toBe('invalid_state')
  })

  it('rolls the site back to the release from before a fired schedule', async () => {
    const s = setup()
    const page = draft(s, 'Story', 'One')
    publishPage(s.ctx, s.admin, page.id)
    await drain(s.ctx, ['publish'])
    const first = currentRelease(s.ctx)
    const published = getPage(s.ctx, page.id).page.publishedVersionId
    applyPageOps(s.ctx, s.publisher, page.id, getPage(s.ctx, page.id).revision, [
      { op: 'update_props', blockId: getPage(s.ctx, page.id).doc.blocks[0]!.id, props: { text: 'Two' } },
    ])
    schedule(s, page.id)
    s.clock.advance(3 * 60 * 60 * 1000)
    await drain(s.ctx)
    expect(getPage(s.ctx, page.id).doc.blocks[0]!.props).toMatchObject({ text: 'Two' })
    await rollbackSite(s.ctx, s.admin, first!.id, 'The launch was wrong.')
    expect(getPage(s.ctx, page.id).page.publishedVersionId).toBe(published)
    expect(currentRelease(s.ctx)?.kind).toBe('rollback')
  })

  it('stores a site time zone and does not rebuild the site for that alone', () => {
    const s = setup()
    expect(() => settingsPatchObject.parse({ timezone: 'Not/AZone' })).toThrow()
    updateSettings(s.ctx, s.admin, { timezone: 'Europe/London' })
    expect(readSettings(s.ctx.db.select().from(sites).all()[0]!.settings).timezone).toBe('Europe/London')
    expect(s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'publish')).all()).toHaveLength(0)
  })
})
