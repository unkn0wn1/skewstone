import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { auditEvents, jobs, releases } from '../server/db/schema'
import { runningAppVersion } from '../server/services/app-version'
import { runJobsOnce } from '../server/services/jobs'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { createPublishHandler, currentRelease, rollbackSite } from '../server/services/publish'
import { publishPage } from '../server/services/publish-now'
import { queueUpgradeRerender, queueUpgradeRerendersOnStart } from '../server/services/upgrade-rerender'
import { queueUpgradeRerendersFromProcess } from '../server/services/worker-handlers'
import { setMultisite } from '../server/services/multisite/state'
import { SitePool } from '../server/services/site-pool'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { readLastPublishedAt } from '../server/repos/install-sites'
import type { ServiceCtx } from '../server/services/context'
import { setup } from './helpers'

const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string

const handlers = {
  publish: createPublishHandler(),
  send_email: { run: () => ({ skipped: true }) },
  purge_cache: { run: () => ({ skipped: true }) },
}

afterEach(() => {
  setMultisite(null)
  vi.unstubAllEnvs()
})

function upgradeJobs(ctx: ServiceCtx) {
  return ctx.db
    .select()
    .from(jobs)
    .all()
    .filter((job) => job.kind === 'publish' && (job.payload as { rebuild?: string }).rebuild === 'upgrade')
}

function setRenderedWith(ctx: ServiceCtx, version: string | null) {
  const live = currentRelease(ctx)!
  const manifest = { ...live.manifest }
  if (version === null) delete manifest.renderedWith
  else manifest.renderedWith = version
  ctx.db.update(releases).set({ manifest }).where(eq(releases.id, live.id)).run()
}

async function publishStandard(s: ReturnType<typeof setup>, title: string) {
  const page = createPage(s.ctx, s.editor, { title, template: 'standard' }).page
  applyPageOps(s.ctx, s.editor, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Hello' } } }])
  publishPage(s.ctx, s.editor, page.id)
  while (await runJobsOnce(s.ctx, handlers)) {}
  return page.id
}

describe('running app version', () => {
  it('uses package.json, and a build commit when the value is a git sha', () => {
    vi.stubEnv('SITEBUILDER_BUILD_COMMIT', 'ABC1234')
    expect(runningAppVersion()).toBe(`${packageVersion}+abc1234`)
    vi.stubEnv('SITEBUILDER_BUILD_COMMIT', 'not a commit')
    expect(runningAppVersion()).toBe(packageVersion)
    vi.stubEnv('SITEBUILDER_BUILD_COMMIT', '')
    const stamp = runningAppVersion()
    expect(stamp === packageVersion || stamp.startsWith(`${packageVersion}+`)).toBe(true)
  })
})

describe('re-render after an upgrade', () => {
  it('queues one rebuild per site with a live release, and a second start queues none', async () => {
    const a = setup()
    const b = setup()
    const quiet = setup()
    const liveId = await publishStandard(a, 'Winter appeal')
    await publishStandard(b, 'Spring appeal')
    setRenderedWith(a.ctx, null)
    setRenderedWith(b.ctx, '0.1.0')
    const draftId = createPage(a.ctx, a.editor, { title: 'Still a draft', template: 'standard' }).page.id
    const published = getPage(a.ctx, liveId).page
    applyPageOps(a.ctx, a.editor, liveId, getPage(a.ctx, liveId).revision, [{ op: 'set_seo', description: 'Not published yet' }])
    const drafted = getPage(a.ctx, liveId).page
    expect(drafted.draftVersionId).not.toBe(drafted.publishedVersionId)
    const pagesBefore = currentRelease(a.ctx)!.manifest.pages

    expect(queueUpgradeRerendersOnStart({ version: '9.9.9', legacy: a.ctx, others: [b.ctx, a.ctx, quiet.ctx] })).toBe(2)
    expect(queueUpgradeRerendersOnStart({ version: '9.9.9', legacy: a.ctx, others: [b.ctx] })).toBe(0)
    expect(upgradeJobs(a.ctx).filter((job) => job.state === 'queued')).toHaveLength(1)
    expect(upgradeJobs(b.ctx).filter((job) => job.state === 'queued')).toHaveLength(1)
    expect(upgradeJobs(quiet.ctx)).toHaveLength(0)
    expect(upgradeJobs(a.ctx)[0]!.payload).toEqual({ rebuild: 'upgrade', renderedWith: '9.9.9' })
    expect(upgradeJobs(a.ctx)[0]!.createdBy).toBe('system')

    while (await runJobsOnce(a.ctx, handlers)) {}
    const next = currentRelease(a.ctx)!
    expect(next.kind).toBe('full_render')
    expect(next.state).toBe('live')
    expect(next.manifest.renderedWith).toBe('9.9.9')
    expect(next.manifest.pages).toEqual(pagesBefore)
    expect(next.manifest.pages[liveId]?.versionId).toBe(published.publishedVersionId)
    expect(next.manifest.pages[draftId]).toBeUndefined()
    const after = getPage(a.ctx, liveId).page
    expect(after.publishedVersionId).toBe(published.publishedVersionId)
    expect(after.draftVersionId).toBe(drafted.draftVersionId)
    expect(after.workflowState).toBe('published')
    expect(getPage(a.ctx, draftId).page.workflowState).toBe('draft')
    const rebuilt = a.ctx.db.select().from(auditEvents).all().find((event) => event.action === 'site.rebuilt')
    expect(rebuilt?.actorType).toBe('system')
    expect(rebuilt?.details).toEqual({ reason: 'upgrade', renderedWith: '9.9.9' })

    expect(queueUpgradeRerender(a.ctx, '9.9.9')).toBe(false)
    expect(upgradeJobs(a.ctx)).toHaveLength(1)
    expect(upgradeJobs(a.ctx)[0]!.state).toBe('done')
  })

  it('does not queue when the live release was already rendered with this version', async () => {
    const s = setup()
    await publishStandard(s, 'Winter appeal')
    setRenderedWith(s.ctx, '9.9.9')
    expect(queueUpgradeRerender(s.ctx, '9.9.9')).toBe(false)
    expect(upgradeJobs(s.ctx)).toHaveLength(0)
  })

  it('retries a failed rebuild on the next start and does not queue a second job while one is waiting', async () => {
    const s = setup()
    await publishStandard(s, 'Winter appeal')
    const liveId = currentRelease(s.ctx)!.id
    setRenderedWith(s.ctx, '0.1.0')
    const publishedAt = readLastPublishedAt(s.install, s.ctx.siteId)
    expect(queueUpgradeRerender(s.ctx, '9.9.9')).toBe(true)
    const failing = {
      ...handlers,
      publish: createPublishHandler({
        writeRelease() {
          throw new Error('disk full')
        },
        switchCurrent() {},
      }),
    }
    while (await runJobsOnce(s.ctx, failing)) {}
    expect(currentRelease(s.ctx)!.id).toBe(liveId)
    expect(currentRelease(s.ctx)!.manifest.renderedWith).toBe('0.1.0')
    expect(readLastPublishedAt(s.install, s.ctx.siteId)).toBe(publishedAt)
    expect(upgradeJobs(s.ctx).filter((job) => job.state === 'queued' || job.state === 'running')).toHaveLength(1)
    expect(queueUpgradeRerender(s.ctx, '9.9.9')).toBe(false)

    s.ctx.db.update(jobs).set({ state: 'failed' }).where(eq(jobs.id, upgradeJobs(s.ctx)[0]!.id)).run()
    expect(queueUpgradeRerender(s.ctx, '9.9.9')).toBe(true)
    expect(upgradeJobs(s.ctx).filter((job) => job.state === 'queued')).toHaveLength(1)
  })

  it('queues the only site when that site is v2', async () => {
    const s = setup()
    await publishStandard(s, 'Winter appeal')
    setRenderedWith(s.ctx, '0.1.0')
    s.install.prepare("UPDATE sites SET storage_ref = 'v2' WHERE id = ?").run(s.ctx.siteId)
    const pool = new SitePool({ cap: 2, dataRoot: s.ctx.paths?.root ?? '.data', migrations: loadMigrationsFromDir, install: s.install, opened: () => s.runtime })
    setMultisite({ install: s.install, pool, dataRoot: s.ctx.paths?.root ?? '.data', rootDomain: null })
    expect(queueUpgradeRerendersFromProcess()).toBe(1)
    expect(upgradeJobs(s.ctx)).toHaveLength(1)
  })

  it('skips the public demo', async () => {
    const s = setup()
    await publishStandard(s, 'Winter appeal')
    setRenderedWith(s.ctx, null)
    vi.stubEnv('SITEBUILDER_DEMO_MODE', '1')
    expect(queueUpgradeRerender(s.ctx, '9.9.9')).toBe(false)
    expect(queueUpgradeRerendersOnStart({ version: '9.9.9', legacy: s.ctx, others: [] })).toBe(0)
    expect(queueUpgradeRerendersFromProcess()).toBe(0)
    expect(upgradeJobs(s.ctx)).toHaveLength(0)
  })
})

describe('last published time', () => {
  it('is set when a release goes live, including a rollback', async () => {
    const s = setup()
    const id = await publishStandard(s, 'Winter appeal')
    const firstRelease = currentRelease(s.ctx)!
    const firstAt = s.ctx.now().toISOString()
    expect(readLastPublishedAt(s.install, s.ctx.siteId)).toBe(firstAt)

    s.clock.advance(60_000)
    applyPageOps(s.ctx, s.editor, id, getPage(s.ctx, id).revision, [{ op: 'set_meta', title: 'Winter appeal two' }])
    publishPage(s.ctx, s.editor, id)
    while (await runJobsOnce(s.ctx, handlers)) {}
    expect(readLastPublishedAt(s.install, s.ctx.siteId)).toBe(s.ctx.now().toISOString())
    expect(readLastPublishedAt(s.install, s.ctx.siteId)).not.toBe(firstAt)

    s.clock.advance(60_000)
    await rollbackSite(s.ctx, s.admin, firstRelease.id, 'Bring the first release back')
    expect(readLastPublishedAt(s.install, s.ctx.siteId)).toBe(s.ctx.now().toISOString())
    const rolled = currentRelease(s.ctx)!
    expect(rolled.kind).toBe('rollback')
    expect(rolled.manifest.renderedWith).toBe(firstRelease.manifest.renderedWith)
  })
})
