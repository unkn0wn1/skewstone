import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { jobs, releases } from '../server/db/schema'
import { enqueueJob, runJobsOnce } from '../server/services/jobs'
import { importClassicSite } from '../server/services/multisite/phase1'
import { provisionSite } from '../server/services/multisite/sites'
import { setMultisite } from '../server/services/multisite/state'
import { createPublishHandler, currentRelease } from '../server/services/publish'
import { publishPage } from '../server/services/publish-now'
import { applyPageOps, createPage } from '../server/services/pages'
import { createSite } from '../server/services/site'
import { activeSites, pinSiteToEvent, SitePool, type PoolSite } from '../server/services/site-pool'
import { SiteRuntime } from '../server/services/site-runtime'
import { drainOtherSites, queueUpgradeRerendersFromProcess } from '../server/services/worker-handlers'
import { setDbHandle } from '../server/utils/state'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { singleSiteFixture, type SiteFixture } from './multisite/fixture'

let f: SiteFixture
let legacy: SiteRuntime
const pools: SitePool[] = []

function makePool(cap: number, opts: { hasPendingJobs?: (rt: SiteRuntime) => boolean; opened?: () => SiteRuntime | null } = {}) {
  const pool = new SitePool({
    cap,
    dataRoot: f.dir,
    migrations: loadMigrationsFromDir,
    install: f.install,
    opened: opts.opened,
    hasPendingJobs: opts.hasPendingJobs,
  })
  pools.push(pool)
  return pool
}

const hasQueuedJobs = (rt: SiteRuntime) => !!rt.handle.sqlite.prepare("SELECT 1 FROM jobs WHERE state = 'queued'").get()

function v2Site(id: string, slug = id): PoolSite {
  return { id, slug, storageRef: 'v2', status: 'active' }
}

beforeEach(() => {
  f = singleSiteFixture()
  importClassicSite(f.handle.sqlite, f.install)
  setDbHandle(f.handle, f.path)
  legacy = new SiteRuntime(
    f.ctx.siteId,
    {
      root: f.dir,
      db: f.path,
      media: join(f.dir, 'media'),
      releases: join(f.dir, 'releases'),
      current: join(f.dir, 'current'),
    } as never,
    f.handle,
    createDefaultRegistry(),
  )
})

afterEach(() => {
  setMultisite(null)
  while (pools.length) pools.pop()!.closeAll()
  f.close()
})

describe('SitePool lease refcounting and eviction protection', () => {
  it('returns an open, usable SQLite handle when cap sites already have pending jobs', () => {
    const pool = makePool(2, { hasPendingJobs: hasQueuedJobs })
    const s1 = v2Site('site_cap0001')
    const s2 = v2Site('site_cap0002')
    const s3 = v2Site('site_cap0003')

    const rt1 = pool.get(s1)
    createSite(rt1.ctx(), { id: s1.id, name: 'One' })
    enqueueJob(rt1.ctx(), 'bin_cleanup', {})

    const rt2 = pool.get(s2)
    createSite(rt2.ctx(), { id: s2.id, name: 'Two' })
    enqueueJob(rt2.ctx(), 'bin_cleanup', {})

    const rt3 = pool.get(s3)
    expect(rt3.handle.sqlite.open).toBe(true)
    expect(pool.has(s3.id)).toBe(true)
    expect(rt3.handle.sqlite.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 })
    expect(pool.has(s1.id)).toBe(true)
    expect(pool.has(s2.id)).toBe(true)
  })

  it('prevents eviction while an acquire() lease is active and evicts after release()', () => {
    const pool = makePool(1)
    const s1 = v2Site('site_lease1')
    const s2 = v2Site('site_lease2')

    const { runtime: rt1, release } = pool.acquire(s1)
    const rt2 = pool.get(s2)

    expect(rt1.handle.sqlite.open).toBe(true)
    expect(rt2.handle.sqlite.open).toBe(true)
    expect(pool.has(s1.id)).toBe(true)
    expect(pool.has(s2.id)).toBe(true)
    expect(rt1.handle.sqlite.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 })

    release()
    expect(pool.has(s1.id)).toBe(false)
    expect(pool.has(s2.id)).toBe(true)
    expect(pool.size()).toBe(1)
  })

  it('treats double release() as a no-op and preserves sibling leases', () => {
    const pool = makePool(1)
    const s1 = v2Site('site_double1')
    const s2 = v2Site('site_double2')

    const first = pool.acquire(s1)
    const second = pool.acquire(s1)

    pool.get(s2)
    expect(pool.has(s1.id)).toBe(true)

    // Calling first.release() twice must not decrement second's lease.
    first.release()
    first.release()
    expect(pool.has(s1.id)).toBe(true)
    expect(first.runtime.handle.sqlite.open).toBe(true)

    second.release()
    expect(pool.has(s1.id)).toBe(false)
    expect(pool.size()).toBe(1)
  })

  it('defers close(siteId) while leased and closes once the last lease releases', () => {
    const pool = makePool(2)
    const s1 = v2Site('site_close1')

    const { runtime, release } = pool.acquire(s1)
    pool.close(s1.id)
    expect(pool.has(s1.id)).toBe(true)
    expect(runtime.handle.sqlite.open).toBe(true)
    expect(runtime.handle.sqlite.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 })

    release()
    expect(pool.has(s1.id)).toBe(false)
    expect(runtime.handle.sqlite.open).toBe(false)
  })

  it('supports sync and async withSite() and releases leases on errors', async () => {
    const pool = makePool(1)
    const s1 = v2Site('site_with001')
    const s2 = v2Site('site_with002')

    const syncVal = pool.withSite(s1, (rt) => {
      pool.get(s2)
      expect(pool.has(s1.id)).toBe(true)
      return rt.siteId
    })
    expect(syncVal).toBe(s1.id)
    expect(pool.has(s1.id)).toBe(false)

    await expect(
      pool.withSite(s1, async () => {
        pool.get(s2)
        expect(pool.has(s1.id)).toBe(true)
        await Promise.resolve()
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(pool.has(s1.id)).toBe(false)
  })

  it('pins to HTTP response events and falls back to get() for synthetic test mocks', () => {
    const pool = makePool(1)
    const s1 = v2Site('site_pin0001')
    const s2 = v2Site('site_pin0002')

    // Real-like EventEmitter response pins until finish/close.
    const res = new EventEmitter() as unknown as ServerResponse
    const event = createEvent({ headers: {}, url: '/', method: 'GET', socket: {} } as unknown as IncomingMessage, res)
    const rt1 = pinSiteToEvent(event, pool, s1)
    pool.get(s2)
    expect(pool.has(s1.id)).toBe(true)
    expect(rt1.handle.sqlite.open).toBe(true)

    ;(res as unknown as EventEmitter).emit('finish')
    ;(res as unknown as EventEmitter).emit('close')
    expect(pool.has(s1.id)).toBe(false)

    // Synthetic mock without .once does not leak a permanent lease.
    const mockRes = { statusCode: 200 } as ServerResponse
    const mockEvent = createEvent({ headers: {}, url: '/', method: 'GET', socket: {} } as unknown as IncomingMessage, mockRes)
    pinSiteToEvent(mockEvent, pool, s1)
    pool.get(s2)
    expect(pool.has(s1.id)).toBe(false)
  })
})

describe('multi-site worker loops with activeSites > cap', () => {
  it('drains all active sites cleanly when activeSites exceeds pool cap', async () => {
    const pool = makePool(2, { opened: () => legacy, hasPendingJobs: hasQueuedJobs })
    const ms = { install: f.install, pool, dataRoot: f.dir, rootDomain: null }
    setMultisite(ms)

    const slugs = ['alpha', 'beta', 'gamma', 'delta']
    const ids: string[] = []
    for (const slug of slugs) {
      const { siteId } = provisionSite(f.install, pool, f.dir, {
        name: `Site ${slug}`,
        slug,
        adminIdentityId: f.people.host.id,
      })
      ids.push(siteId)
    }

    const sites = activeSites(f.install)
    expect(sites.length).toBeGreaterThan(2)

    for (const id of ids) {
      const site = sites.find((s) => s.id === id)!
      pool.withSite(site, (rt) => {
        enqueueJob(rt.ctx(), 'bin_cleanup', {})
      })
    }

    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    await drainOtherSites(ms, new Map())
    errors.mockRestore()

    for (const id of ids) {
      const site = sites.find((s) => s.id === id)!
      const state = pool.withSite(site, (rt) =>
        rt.handle.sqlite.prepare("SELECT state FROM jobs WHERE kind = 'bin_cleanup'").pluck().get(),
      )
      expect(state).toBe('done')
    }
    expect(pool.size()).toBeLessThanOrEqual(2)
  })

  it('queues upgrade re-renders across all active sites when activeSites exceeds pool cap', async () => {
    const pool = makePool(2, { opened: () => legacy, hasPendingJobs: hasQueuedJobs })
    const ms = { install: f.install, pool, dataRoot: f.dir, rootDomain: null }
    setMultisite(ms)

    const slugs = ['one', 'two', 'three', 'four']
    const ids: string[] = []
    const handlers = {
      publish: createPublishHandler(),
      send_email: { run: () => ({ skipped: true }) },
      purge_cache: { run: () => ({ skipped: true }) },
    }
    const admin = { id: f.people.host.id, role: 'admin' as const, isOperator: true }

    for (const slug of slugs) {
      const { siteId } = provisionSite(f.install, pool, f.dir, {
        name: `Site ${slug}`,
        slug,
        adminIdentityId: f.people.host.id,
      })
      ids.push(siteId)
      const site = activeSites(f.install).find((s) => s.id === siteId)!
      await pool.withSite(site, async (rt) => {
        const ctx = rt.ctx()
        const { page } = createPage(ctx, admin, { title: `Page ${slug}`, template: 'standard' })
        applyPageOps(ctx, admin, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: slug } } }])
        publishPage(ctx, admin, page.id)
        while (await runJobsOnce(ctx, handlers)) {}
        const live = currentRelease(ctx)!
        ctx.db.update(releases).set({ manifest: { ...live.manifest, renderedWith: '0.0.1-old' } }).where(eq(releases.id, live.id)).run()
      })
    }

    const queued = queueUpgradeRerendersFromProcess()
    expect(queued).toBe(4)

    const sites = activeSites(f.install)
    for (const id of ids) {
      const site = sites.find((s) => s.id === id)!
      const upgradeCount = pool.withSite(site, (rt) =>
        rt.ctx().db.select().from(jobs).all().filter((j) => j.kind === 'publish' && (j.payload as { rebuild?: string }).rebuild === 'upgrade').length,
      )
      expect(upgradeCount).toBe(1)
    }
  })
})
