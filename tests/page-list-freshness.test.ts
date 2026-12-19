import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { newId } from '../shared/ids'
import { readSettings } from '../shared/settings'
import { jobs, pages, releases, schedules, sites } from '../server/db/schema'
import { findPendingListingRebuild, findSchedule, insertSchedule } from '../server/repos/schedules'
import { enqueueJob, getJob, runJobsOnce } from '../server/services/jobs'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { createPublishHandler, currentRelease, noopReleaseWriter, unpublishPage, type WriteReleaseInput } from '../server/services/publish'
import { publishBrand, publishPage } from '../server/services/publish-now'
import { createFileReleaseWriter, readCurrentReleaseId } from '../server/services/release'
import { htmlPathFor } from '../server/services/render'
import { createPageListRefreshHandler, ensureListingsScheduled, fireListingsRebuild } from '../server/services/page-list-refresh'
import { createFireScheduleHandler } from '../server/services/schedules/fire'
import { startAiSession } from '../server/services/ai'
import { bindChatSession, chatCreateDraft } from '../server/services/agent/chat-ops'
import { chatPrincipal } from '../server/services/agent/principal'
import { setup } from './helpers'

const writes: WriteReleaseInput[] = []
const spy = { writeRelease: (input: WriteReleaseInput) => { writes.push(input) }, switchCurrent() {} }
const light = { send_email: { run: () => ({ skipped: true }) }, purge_cache: { run: () => ({ skipped: true }) } }

function drain(s: ReturnType<typeof setup>, extra: Record<string, { run: (...args: never[]) => unknown }> = {}) {
  const handlers = { publish: createPublishHandler(spy), ...light, ...extra }
  return (async () => { while (await runJobsOnce(s.ctx, handlers)) {} })()
}

function quote(title: string) {
  return { op: 'add_block' as const, block: { type: 'Quote', props: { text: title } } }
}

async function livePage(s: ReturnType<typeof setup>, title: string, extra: Parameters<typeof applyPageOps>[4] = [], opts: { slug?: string; parentId?: string } = {}) {
  const { page } = createPage(s.ctx, s.editor, { title, template: 'standard', slug: opts.slug, parentId: opts.parentId })
  applyPageOps(s.ctx, s.editor, page.id, 0, [quote(title), ...extra])
  publishPage(s.ctx, s.admin, page.id)
  await drain(s)
  return page
}

describe('page list freshness', () => {
  it('redraws every Page list page when a page is published without a title change, including a list inside Columns', async () => {
    const s = setup()
    writes.length = 0
    const index = await livePage(s, 'News', [{
      op: 'add_block',
      block: {
        type: 'Columns',
        props: {
          ratio: '1:1',
          gap: 'small',
          stack: [0, 1],
          columns: [
            { align: 'top', blocks: [{ type: 'PageList', props: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' } }] },
            { align: 'top', blocks: [] },
          ],
        },
      },
    }], { slug: 'news' })
    const story = await livePage(s, 'Winter fair', [], { slug: 'winter-fair' })
    applyPageOps(s.ctx, s.editor, story.id, getPage(s.ctx, story.id).revision, [{ op: 'set_seo', description: 'A new line' }])
    writes.length = 0
    publishPage(s.ctx, s.admin, story.id)
    await drain(s)
    const changed = writes.at(-1)!.changedPageIds
    expect(changed).toContain(index.id)
    expect(changed).toContain(story.id)
    expect(changed.filter((id) => id === index.id)).toHaveLength(1)
  })

  it('redraws Page list pages when a page is unpublished', async () => {
    const s = setup()
    const index = await livePage(s, 'News', [{
      op: 'add_block',
      block: { type: 'PageList', props: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' } },
    }], { slug: 'news' })
    const story = await livePage(s, 'Winter fair', [], { slug: 'winter-fair' })
    writes.length = 0
    unpublishPage(s.ctx, s.admin, story.id)
    await drain(s)
    expect(writes.at(-1)!.changedPageIds).toContain(index.id)
  })

  it('keeps a brand publish as one full redraw', async () => {
    const s = setup()
    const index = await livePage(s, 'News', [{
      op: 'add_block',
      block: { type: 'PageList', props: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' } },
    }], { slug: 'news' })
    await livePage(s, 'About', [], { slug: 'about' })
    writes.length = 0
    publishBrand(s.ctx, s.admin)
    await drain(s)
    const changed = writes.at(-1)!.changedPageIds
    expect(new Set(changed).size).toBe(changed.length)
    expect(changed.filter((id) => id === index.id)).toHaveLength(1)
    expect(changed).toHaveLength(2)
  })
})

describe('folder feeds', () => {
  it('writes a feed, leaves out hidden and noindex pages, links the folder, and deletes a stale feed', async () => {
    const s = setup()
    s.ctx.db.update(sites).set({ primaryDomain: 'example.org' }).where(eq(sites.id, s.ctx.siteId)).run()
    const root = mkdtempSync(join(tmpdir(), 'sb-feeds-'))
    const writer = createFileReleaseWriter(root, { keep: 10 })
    const handlers = { publish: createPublishHandler(writer), ...light }
    const go = async () => { while (await runJobsOnce(s.ctx, handlers)) {} }

    const { page: news } = createPage(s.ctx, s.editor, { title: 'News', template: 'standard', slug: 'news' })
    applyPageOps(s.ctx, s.editor, news.id, 0, [{
      op: 'add_block',
      block: { type: 'PageList', props: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' } },
    }])
    const { page: winter } = createPage(s.ctx, s.editor, { title: 'Winter', template: 'standard', slug: 'winter', parentId: news.id })
    applyPageOps(s.ctx, s.editor, winter.id, 0, [quote('Winter'), { op: 'set_listing', date: '2026-11-17' }])
    const { page: secret } = createPage(s.ctx, s.editor, { title: 'Secret', template: 'standard', slug: 'secret', parentId: news.id })
    applyPageOps(s.ctx, s.editor, secret.id, 0, [quote('Secret'), { op: 'set_listing', hideFromLists: true }])
    const { page: quiet } = createPage(s.ctx, s.editor, { title: 'Quiet', template: 'standard', slug: 'quiet', parentId: news.id })
    applyPageOps(s.ctx, s.editor, quiet.id, 0, [quote('Quiet'), { op: 'set_seo', noindex: true }])
    for (const id of [news.id, winter.id, secret.id, quiet.id]) publishPage(s.ctx, s.admin, id)
    await go()

    const releaseId = readCurrentReleaseId(root)!
    const feed = readFileSync(join(root, 'releases', releaseId, 'news', 'feed.xml'), 'utf8')
    const rootFeed = readFileSync(join(root, 'releases', releaseId, 'feed.xml'), 'utf8')
    expect(feed).toContain('Winter')
    expect(feed).not.toContain('Secret')
    expect(feed).not.toContain('Quiet')
    expect(rootFeed).toContain('Winter')
    expect(rootFeed).not.toContain('Secret')
    const html = readFileSync(join(root, 'releases', releaseId, htmlPathFor('/news')), 'utf8')
    expect(html).toContain('rel="alternate" type="application/rss+xml" href="https://example.org/news/feed.xml"')
    expect(html).toContain('Quiet')
    expect(html).not.toContain('Secret')
    const tags = readFileSync(join(root, 'releases', releaseId, 'cache-tags.map'), 'utf8')
    const prefix = `${s.ctx.siteId}:`
    expect(tags).toContain(`"/feed.xml" "${prefix}feeds ${prefix}shell"`)
    expect(tags).toContain(`"/news/feed.xml" "${prefix}feeds ${prefix}shell"`)
    const purge = s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'purge_cache')).all().at(-1)
    expect((purge?.payload as { tags: string[] }).tags).toContain('feeds')

    unpublishPage(s.ctx, s.admin, winter.id)
    unpublishPage(s.ctx, s.admin, secret.id)
    unpublishPage(s.ctx, s.admin, quiet.id)
    await go()
    const next = readCurrentReleaseId(root)!
    expect(existsSync(join(root, 'releases', next, 'news', 'feed.xml'))).toBe(false)
    expect(existsSync(join(root, 'releases', next, 'feed.xml'))).toBe(true)
  })
})

describe('published page type', () => {
  it('keeps a draft page-type change out of type lists until that page is published', async () => {
    const s = setup()
    const root = mkdtempSync(join(tmpdir(), 'sb-types-'))
    const writer = createFileReleaseWriter(root, { keep: 10 })
    const handlers = { publish: createPublishHandler(writer), ...light }
    const go = async () => { while (await runJobsOnce(s.ctx, handlers)) {} }

    const { page: standardList } = createPage(s.ctx, s.editor, { title: 'Standard stories', template: 'standard', slug: 'standard-stories' })
    applyPageOps(s.ctx, s.editor, standardList.id, 0, [{
      op: 'add_block',
      block: { type: 'PageList', props: { heading: 'Standard', source: { kind: 'type', pageType: 'standard' }, sort: 'title' } },
    }])
    const { page: campaignList } = createPage(s.ctx, s.editor, { title: 'Campaign stories', template: 'standard', slug: 'campaign-stories' })
    applyPageOps(s.ctx, s.editor, campaignList.id, 0, [{
      op: 'add_block',
      block: { type: 'PageList', props: { heading: 'Campaigns', source: { kind: 'type', pageType: 'campaign' }, sort: 'title' } },
    }])
    const { page: winter } = createPage(s.ctx, s.editor, { title: 'Winter fair', template: 'standard', slug: 'winter-fair' })
    applyPageOps(s.ctx, s.editor, winter.id, 0, [quote('Winter fair')])
    for (const id of [standardList.id, campaignList.id, winter.id]) publishPage(s.ctx, s.admin, id)
    await go()

    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: winter.id })
    chatCreateDraft(s.ctx, bindChatSession(chatPrincipal(s.editor, session.id), session), { title: 'Winter fair', template: 'campaign' })
    expect(s.ctx.db.select().from(pages).where(eq(pages.id, winter.id)).get()?.template).toBe('campaign')
    expect(currentRelease(s.ctx)!.manifest.pages[winter.id]?.pageType).toBe('standard')

    const { page: about } = createPage(s.ctx, s.editor, { title: 'About', template: 'standard', slug: 'about' })
    applyPageOps(s.ctx, s.editor, about.id, 0, [quote('About')])
    publishPage(s.ctx, s.admin, about.id)
    await go()

    const releaseId = currentRelease(s.ctx)!.id
    const standardHtml = readFileSync(join(root, 'releases', releaseId, htmlPathFor('/standard-stories')), 'utf8')
    const campaignHtml = readFileSync(join(root, 'releases', releaseId, htmlPathFor('/campaign-stories')), 'utf8')
    expect(standardHtml).toContain('Winter fair')
    expect(campaignHtml).not.toContain('Winter fair')
    expect(currentRelease(s.ctx)!.manifest.pages[winter.id]?.pageType).toBe('standard')
  })
})

describe('nightly listing rebuild', () => {
  it('keeps one pending row at 03:00 UTC when the site has no zone, and a second insert does nothing', async () => {
    const s = setup()
    const { page } = createPage(s.ctx, s.editor, { title: 'Home', template: 'standard' })
    applyPageOps(s.ctx, s.editor, page.id, 0, [quote('Home')])
    publishPage(s.ctx, s.admin, page.id)
    while (await runJobsOnce(s.ctx, { publish: createPublishHandler(noopReleaseWriter), ...light })) {}
    expect(ensureListingsScheduled(s.ctx)).toBeTruthy()
    const row = findPendingListingRebuild(s.ctx.db, s.ctx.siteId)!
    expect(row.runAt).toBe('2026-11-17T03:00:00.000Z')
    expect(row.pageId).toBeNull()
    expect(row.createdBy).toBe('system')
    expect(ensureListingsScheduled(s.ctx)).toBeNull()
    expect(findPendingListingRebuild(s.ctx.db, s.ctx.siteId)?.id).toBe(row.id)
  })

  it('uses the site zone for the next night', async () => {
    const s = setup()
    const { page } = createPage(s.ctx, s.editor, { title: 'Home', template: 'standard' })
    applyPageOps(s.ctx, s.editor, page.id, 0, [quote('Home')])
    publishPage(s.ctx, s.admin, page.id)
    while (await runJobsOnce(s.ctx, { publish: createPublishHandler(noopReleaseWriter), ...light })) {}
    const saved = readSettings(s.ctx.db.select().from(sites).where(eq(sites.id, s.ctx.siteId)).get()!.settings)
    saved.timezone = 'America/New_York'
    s.ctx.db.update(sites).set({ settings: saved }).where(eq(sites.id, s.ctx.siteId)).run()
    ensureListingsScheduled(s.ctx)
    expect(findPendingListingRebuild(s.ctx.db, s.ctx.siteId)?.runAt).toBe('2026-11-17T08:00:00.000Z')
  })

  it('does not schedule a first night before the site has a live release', () => {
    const s = setup()
    expect(ensureListingsScheduled(s.ctx)).toBeNull()
  })

  it('still fails a page schedule that has no page', async () => {
    const s = setup()
    const id = newId('schedule', s.clock.t)
    insertSchedule(s.ctx.db, {
      id,
      siteId: s.ctx.siteId,
      kind: 'publish_page',
      pageId: null,
      runAt: s.clock.now().toISOString(),
      status: 'scheduled',
      jobId: null,
      createdBy: s.admin.id,
      tokenId: null,
      note: null,
      overrideReason: null,
      redirectTo: null,
      draftRevision: null,
      result: null,
      createdAt: s.clock.now().toISOString(),
      finishedAt: null,
    })
    const jobId = enqueueJob(s.ctx, 'fire_schedule', { scheduleId: id }, { createdBy: s.admin.id })
    s.ctx.db.update(schedules).set({ jobId }).where(eq(schedules.id, id)).run()
    await runJobsOnce(s.ctx, { fire_schedule: createFireScheduleHandler() })
    expect(findSchedule(s.ctx.db, s.ctx.siteId, id)?.result).toMatchObject({ reason: 'This schedule has no page.' })
  })

  it('enqueues one refresh for a rebuild row and does not enqueue a second while one is waiting', () => {
    const s = setup()
    const waiting = enqueueJob(s.ctx, 'page_list_refresh', {}, { createdBy: 'system' })
    const id = newId('schedule', s.clock.t)
    const row = {
      id,
      siteId: s.ctx.siteId,
      kind: 'rebuild_listings',
      pageId: null,
      runAt: s.clock.now().toISOString(),
      status: 'scheduled' as const,
      jobId: null,
      createdBy: 'system',
      tokenId: null,
      note: null,
      overrideReason: null,
      redirectTo: null,
      draftRevision: null,
      result: null,
      createdAt: s.clock.now().toISOString(),
      finishedAt: null,
    }
    insertSchedule(s.ctx.db, row)
    expect(fireListingsRebuild(s.ctx, row).queued).toBe(false)
    expect(findSchedule(s.ctx.db, s.ctx.siteId, id)?.status).toBe('done')
    const queued = s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'page_list_refresh')).all()
    expect(queued.map((job) => job.id)).toEqual([waiting])
  })

  it('does not burn an attempt while a publish is in flight', async () => {
    const s = setup()
    const publishId = enqueueJob(s.ctx, 'publish', {}, { createdBy: s.admin.id })
    s.ctx.db.update(jobs).set({ state: 'running', leaseUntil: new Date(s.clock.t + 120_000).toISOString() }).where(eq(jobs.id, publishId)).run()
    const refreshId = enqueueJob(s.ctx, 'page_list_refresh', {}, { createdBy: 'system' })
    await runJobsOnce(s.ctx, { page_list_refresh: createPageListRefreshHandler(noopReleaseWriter), ...light })
    const job = getJob(s.ctx, refreshId)!
    expect(job.state).toBe('queued')
    expect(job.attempts).toBe(0)
    expect(new Date(job.runAt).getTime()).toBe(s.clock.t + 30_000)
  })

  it('skips the release when no Page list exists and still queues the next night', async () => {
    const s = setup()
    await livePage(s, 'About', [], { slug: 'about' })
    const before = s.ctx.db.select().from(releases).all().length
    const handler = createPageListRefreshHandler(noopReleaseWriter)
    const result = await handler.run!(s.ctx, getJob(s.ctx, enqueueJob(s.ctx, 'page_list_refresh', {}, { createdBy: 'system' }))!)
    expect(result).toEqual({ skipped: true })
    expect(s.ctx.db.select().from(releases).all().length).toBe(before)
    expect(findPendingListingRebuild(s.ctx.db, s.ctx.siteId)?.runAt).toBe('2026-11-17T03:00:00.000Z')
  })

  it('queues the next night when the refresh fails for good', async () => {
    const s = setup()
    await livePage(s, 'News', [{
      op: 'add_block',
      block: { type: 'PageList', props: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' } },
    }], { slug: 'news' })
    const handler = createPageListRefreshHandler({ writeRelease() { throw new Error('disk full') }, switchCurrent() {} })
    const id = enqueueJob(s.ctx, 'page_list_refresh', {}, { createdBy: 'system', maxAttempts: 1 })
    await runJobsOnce(s.ctx, { page_list_refresh: handler, ...light })
    expect(getJob(s.ctx, id)?.state).toBe('failed')
    expect(findPendingListingRebuild(s.ctx.db, s.ctx.siteId)).toBeTruthy()
  })

  it('drops an expired pin and a past event after local midnight, and leaves version pointers alone', async () => {
    const s = setup()
    const root = mkdtempSync(join(tmpdir(), 'sb-lists-'))
    const writer = createFileReleaseWriter(root, { keep: 10 })
    const handlers = {
      publish: createPublishHandler(writer),
      page_list_refresh: createPageListRefreshHandler(writer),
      ...light,
    }
    const go = async () => { while (await runJobsOnce(s.ctx, handlers)) {} }
    const { page: news } = createPage(s.ctx, s.editor, { title: 'News', template: 'standard', slug: 'news' })
    const { page: pinned } = createPage(s.ctx, s.editor, { title: 'Pinned open day', template: 'standard', slug: 'open-day' })
    const { page: past } = createPage(s.ctx, s.editor, { title: 'Past talk', template: 'standard', slug: 'past-talk' })
    const { page: future } = createPage(s.ctx, s.editor, { title: 'Future fair', template: 'standard', slug: 'future-fair' })
    applyPageOps(s.ctx, s.editor, pinned.id, 0, [quote('Pinned'), { op: 'set_listing', date: '2026-11-17' }])
    applyPageOps(s.ctx, s.editor, past.id, 0, [quote('Past'), { op: 'set_listing', date: '2026-11-17' }])
    applyPageOps(s.ctx, s.editor, future.id, 0, [quote('Future'), { op: 'set_listing', date: '2026-11-20' }])
    applyPageOps(s.ctx, s.editor, news.id, 0, [{
      op: 'add_block',
      block: {
        type: 'PageList',
        props: {
          heading: 'Soon',
          source: { kind: 'folder', path: '/' },
          sort: 'newest',
          upcoming: true,
          pins: [{ pageId: pinned.id, until: '2026-11-17' }],
        },
      },
    }])
    for (const id of [pinned.id, past.id, future.id, news.id]) publishPage(s.ctx, s.admin, id)
    await go()
    const version = s.ctx.db.select().from(pages).where(eq(pages.id, news.id)).get()!.publishedVersionId
    const firstId = readCurrentReleaseId(root)!
    const first = readFileSync(join(root, 'releases', firstId, htmlPathFor('/news')), 'utf8')
    expect(first).toContain('Pinned open day')
    expect(first).toContain('Past talk')
    expect(first).toContain('Future fair')

    s.clock.advance(24 * 60 * 60 * 1000)
    enqueueJob(s.ctx, 'page_list_refresh', {}, { createdBy: 'system' })
    await go()
    const html = readFileSync(join(root, 'releases', readCurrentReleaseId(root)!, htmlPathFor('/news')), 'utf8')
    expect(html).not.toContain('Pinned open day')
    expect(html).not.toContain('Past talk')
    expect(html).toContain('Future fair')
    expect(s.ctx.db.select().from(pages).where(eq(pages.id, news.id)).get()!.publishedVersionId).toBe(version)
    expect(readCurrentReleaseId(root)).not.toBe(firstId)
    expect(currentRelease(s.ctx)!.id).toBe(readCurrentReleaseId(root))
    expect(findPendingListingRebuild(s.ctx.db, s.ctx.siteId)?.runAt).toBe('2026-11-18T03:00:00.000Z')
  })
})
