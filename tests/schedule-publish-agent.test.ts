import { describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { agentCalls, changes, jobs, schedules } from '../server/db/schema'
import { callOperation, world, addToken, type World } from './agent-helpers'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { setAgentsPaused, revokeAgentToken, updateAgentToken } from '../server/services/agent/tokens'
import { setToken } from '../server/services/agent/token-store'
import { installOf } from '../server/services/install-db'
import { AppError } from '../server/services/errors'
import { runJobsOnce, type JobHandlers } from '../server/services/jobs'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { createPublishHandler } from '../server/services/publish'
import { createFireScheduleHandler } from '../server/services/schedules/fire'
import { iso } from '../server/services/context'

const REASON = 'The owner asked for this time.'
const AT = '2026-11-17T06:00'

const handlers: JobHandlers = {
  publish: createPublishHandler(),
  fire_schedule: createFireScheduleHandler(),
  send_email: { run: () => ({ skipped: true }) },
  purge_cache: { run: () => ({ skipped: true }) },
}

async function drain(ctx: World['ctx']) {
  for (let i = 0; i < 8; i++) if ((await runJobsOnce(ctx, handlers)) === 0) return
}

async function codeOf(fn: () => unknown): Promise<string> {
  try {
    await fn()
    return 'ok'
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
}

function scheduleRow(w: World, id: string) {
  return w.ctx.db.select().from(schedules).where(eq(schedules.id, id)).get()!
}

function publishCount(w: World, tokenId: string) {
  return w.ctx.db.select().from(agentCalls).where(and(eq(agentCalls.tokenId, tokenId), eq(agentCalls.kind, 'publish'))).all().length
}

describe('scheduled publish for an agent', () => {
  it('schedules, lists and cancels through the four tools, and a read-only token is refused', async () => {
    const w = await world()
    const page = createPage(w.ctx, w.admin, { title: 'Later', template: 'standard' }).page
    applyPageOps(w.ctx, w.admin, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Soon', attribution: 'A volunteer' } } }])
    expect(publishCount(w, w.tokenId)).toBe(0)
    const made = callOperation(w.ctx, w.agent, 'schedule_page_publish', { page_id: page.id, at: AT, reason: REASON }) as {
      schedule: { schedule_id: string; timezone: string }
    }
    expect(made.schedule.timezone).toBe('UTC')
    expect(publishCount(w, w.tokenId)).toBe(0)
    const listed = callOperation(w.ctx, w.agent, 'list_page_schedules', { page_id: page.id }) as { timezone: string; schedules: { schedule_id: string }[] }
    expect(listed.timezone).toBe('UTC')
    expect(listed.schedules.map((item) => item.schedule_id)).toContain(made.schedule.schedule_id)
    callOperation(w.ctx, w.agent, 'cancel_page_schedule', { schedule_id: made.schedule.schedule_id, reason: 'The owner changed the date.' })
    expect(scheduleRow(w, made.schedule.schedule_id).status).toBe('cancelled')
    const reader = addToken(w, { name: 'Reader', access: 'read' })
    expect(await codeOf(() => callOperation(w.ctx, reader.agent, 'schedule_page_publish', { page_id: page.id, at: AT, reason: REASON }))).toBe('forbidden')
  })

  it('blocks schedule publish on an edit_sections deny and schedule unpublish on a manage_pages deny', async () => {
    const sections = await world([{ label: 'No sections', actions: ['edit_sections'], result: 'deny' }])
    const page = createPage(sections.ctx, sections.admin, { title: 'Denied', template: 'standard' }).page
    expect(await codeOf(() => callOperation(sections.ctx, sections.agent, 'schedule_page_publish', { page_id: page.id, at: AT, reason: REASON }))).toBe('rule_denied')
    const pages = await world([{ label: 'No pages', actions: ['manage_pages'], result: 'deny' }])
    expect(await codeOf(() => callOperation(pages.ctx, pages.agent, 'schedule_page_unpublish', { page_id: pages.pageId, at: AT, reason: REASON }))).toBe('rule_denied')
  })

  it('counts a publish when the schedule fires, and undo cancels a pending schedule but refuses one that ran', async () => {
    const w = await world()
    const made = callOperation(w.ctx, w.agent, 'schedule_page_publish', { page_id: w.pageId, at: AT, reason: REASON }) as { schedule: { schedule_id: string } }
    expect(publishCount(w, w.tokenId)).toBe(0)
    const change = w.ctx.db.select().from(changes).where(eq(changes.title, 'schedule_page_publish')).all().at(-1)!
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: change.id, reason: 'The owner cancelled it.' })
    expect(scheduleRow(w, made.schedule.schedule_id).status).toBe('cancelled')

    const loaded = getPage(w.ctx, w.pageId)
    applyPageOps(w.ctx, w.admin, w.pageId, loaded.revision, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Changed', attribution: 'A volunteer' } } }])
    const again = callOperation(w.ctx, w.agent, 'schedule_page_publish', { page_id: w.pageId, at: '2026-11-17T07:00', reason: REASON }) as { schedule: { schedule_id: string } }
    w.clock.advance(8 * 60 * 60 * 1000)
    await drain(w.ctx)
    expect(scheduleRow(w, again.schedule.schedule_id).status).toBe('done')
    expect(publishCount(w, w.tokenId)).toBe(1)
    const fired = w.ctx.db.select().from(changes).where(eq(changes.title, 'schedule_page_publish')).all().at(-1)!
    expect(await codeOf(() => callOperation(w.ctx, w.agent, 'undo_change', { change_id: fired.id, reason: 'Too late to cancel.' }))).toBe('invalid_state')
  })

  it('cancels pending schedules when the token is revoked, skips a token revoked underneath it, and defers a paused token', async () => {
    const w = await world()
    const page = createPage(w.ctx, w.admin, { title: 'Token', template: 'standard' }).page
    applyPageOps(w.ctx, w.admin, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Wait', attribution: 'A volunteer' } } }])
    const made = callOperation(w.ctx, w.agent, 'schedule_page_publish', { page_id: page.id, at: AT, reason: REASON }) as { schedule: { schedule_id: string } }
    revokeAgentToken(w.ctx, w.admin, w.tokenId)
    expect(scheduleRow(w, made.schedule.schedule_id).status).toBe('cancelled')
    expect(scheduleRow(w, made.schedule.schedule_id).result).toMatchObject({ reason: 'token_revoked' })

    const other = addToken(w, { name: 'Other', access: 'draft' })
    const quiet = callOperation(w.ctx, other.agent, 'schedule_page_publish', { page_id: page.id, at: AT, reason: REASON }) as { schedule: { schedule_id: string } }
    setToken(installOf(w.ctx), other.id, { status: 'revoked', revokedAt: iso(w.ctx) })
    w.clock.advance(7 * 60 * 60 * 1000)
    for (let i = 0; i < 4; i++) if ((await runJobsOnce(w.ctx, handlers, ['light'])) === 0) break
    expect(scheduleRow(w, quiet.schedule.schedule_id).status).toBe('skipped')
    expect(scheduleRow(w, quiet.schedule.schedule_id).result).toMatchObject({ reason: 'token_revoked' })

    const paused = addToken(w, { name: 'Paused', access: 'draft' })
    const held = callOperation(w.ctx, paused.agent, 'schedule_page_publish', { page_id: page.id, at: '2026-11-17T12:00', reason: REASON }) as { schedule: { schedule_id: string } }
    setToken(installOf(w.ctx), paused.id, { status: 'paused', pausedReason: 'Hold.' })
    w.clock.advance(6 * 60 * 60 * 1000)
    await runJobsOnce(w.ctx, handlers, ['light'])
    const job = w.ctx.db.select().from(schedules).where(eq(schedules.id, held.schedule.schedule_id)).get()!
    const queued = w.ctx.db.select().from(jobs).where(eq(jobs.id, job.jobId!)).get()!
    expect(job.status).toBe('scheduled')
    expect(queued.attempts).toBe(0)
    expect(queued.state).toBe('queued')
    expect(new Date(queued.runAt).getTime() - w.clock.t).toBe(15 * 60_000)
  })

  it('defers a token schedule while pause-all is on, and a session schedule still fires', async () => {
    const w = await world()
    const page = createPage(w.ctx, w.admin, { title: 'Pause', template: 'standard' }).page
    applyPageOps(w.ctx, w.admin, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Hold', attribution: 'A volunteer' } } }])
    const made = callOperation(w.ctx, w.agent, 'schedule_page_publish', { page_id: page.id, at: AT, reason: REASON }) as { schedule: { schedule_id: string } }
    setAgentsPaused(w.ctx, w.admin, true)
    w.clock.advance(7 * 60 * 60 * 1000)
    await runJobsOnce(w.ctx, handlers, ['light'])
    expect(scheduleRow(w, made.schedule.schedule_id).status).toBe('scheduled')

    const sessionPage = createPage(w.ctx, w.admin, { title: 'Person', template: 'standard' }).page
    applyPageOps(w.ctx, w.admin, sessionPage.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Person', attribution: 'A volunteer' } } }])
    const session = invoke(w.ctx, guiPrincipal(w.admin), 'schedule_page_publish', { page_id: sessionPage.id, at: '2026-11-17T08:00', reason: REASON }) as {
      schedule: { schedule_id: string }
    }
    w.clock.advance(2 * 60 * 60 * 1000)
    await drain(w.ctx)
    expect(scheduleRow(w, session.schedule.schedule_id).status).toBe('done')
  })

  it('skips an expired token, a token made read-only, a deny rule added later, and a token pinned to another site', async () => {
    const w = await world()
    const page = createPage(w.ctx, w.admin, { title: 'Token later', template: 'standard' }).page
    applyPageOps(w.ctx, w.admin, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Wait', attribution: 'A volunteer' } } }])

    const expiring = addToken(w, { name: 'Expiring', access: 'draft' })
    const expired = callOperation(w.ctx, expiring.agent, 'schedule_page_publish', { page_id: page.id, at: '2026-11-17T06:00', reason: REASON }) as { schedule: { schedule_id: string } }
    setToken(installOf(w.ctx), expiring.id, { expiresAt: '2026-11-16T00:00:00.000Z' })
    w.clock.advance(7 * 60 * 60 * 1000)
    for (let i = 0; i < 4; i++) if ((await runJobsOnce(w.ctx, handlers, ['light'])) === 0) break
    expect(scheduleRow(w, expired.schedule.schedule_id).status).toBe('skipped')
    expect(scheduleRow(w, expired.schedule.schedule_id).result).toMatchObject({ reason: 'token_expired' })

    const narrowed = addToken(w, { name: 'Narrowed', access: 'draft' })
    const readOnly = callOperation(w.ctx, narrowed.agent, 'schedule_page_publish', { page_id: page.id, at: '2026-11-17T10:00', reason: REASON }) as { schedule: { schedule_id: string } }
    updateAgentToken(w.ctx, w.admin, narrowed.id, { access: 'read' })
    w.clock.advance(3 * 60 * 60 * 1000)
    for (let i = 0; i < 4; i++) if ((await runJobsOnce(w.ctx, handlers, ['light'])) === 0) break
    expect(scheduleRow(w, readOnly.schedule.schedule_id).result).toMatchObject({ reason: 'no_longer_allowed' })

    const ruled = addToken(w, { name: 'Ruled', access: 'draft' })
    const denied = callOperation(w.ctx, ruled.agent, 'schedule_page_publish', { page_id: page.id, at: '2026-11-17T13:00', reason: REASON }) as { schedule: { schedule_id: string } }
    updateAgentToken(w.ctx, w.admin, ruled.id, { rules: [{ label: 'No sections', actions: ['edit_sections'], result: 'deny' }] })
    w.clock.advance(3 * 60 * 60 * 1000)
    for (let i = 0; i < 4; i++) if ((await runJobsOnce(w.ctx, handlers, ['light'])) === 0) break
    expect(scheduleRow(w, denied.schedule.schedule_id).result).toMatchObject({ reason: 'no_longer_allowed' })

    const otherSite = 'site_other_pin'
    w.install.prepare(`INSERT INTO sites (id, slug, name, status, storage_ref, created_at) VALUES (?, 'other-pin', 'Other', 'active', 'v2', ?)`).run(otherSite, w.clock.now().toISOString())
    w.install.prepare(`INSERT INTO memberships (identity_id, site_id, role, status, invited_by, created_at) VALUES (?, ?, 'admin', 'active', NULL, ?)`).run(w.admin.id, otherSite, w.clock.now().toISOString())
    const pinned = addToken(w, { name: 'Pinned', access: 'draft' })
    const elsewhere = callOperation(w.ctx, pinned.agent, 'schedule_page_publish', { page_id: page.id, at: '2026-11-17T16:00', reason: REASON }) as { schedule: { schedule_id: string } }
    updateAgentToken(w.ctx, w.admin, pinned.id, { siteIds: [otherSite] })
    w.clock.advance(3 * 60 * 60 * 1000)
    for (let i = 0; i < 4; i++) if ((await runJobsOnce(w.ctx, handlers, ['light'])) === 0) break
    expect(scheduleRow(w, elsewhere.schedule.schedule_id).result).toMatchObject({ reason: 'no_longer_allowed' })
    expect(getPage(w.ctx, page.id).page.publishedVersionId).toBeNull()
  })
})
