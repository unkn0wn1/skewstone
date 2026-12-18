import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { sites } from '../server/db/schema'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { createPublishHandler, currentRelease } from '../server/services/publish'
import { publishPage } from '../server/services/publish-now'
import { createFileReleaseWriter } from '../server/services/release'
import { htmlPathFor, loadSiteRenderContext } from '../server/services/render'
import { runJobsOnce } from '../server/services/jobs'
import { setup } from './helpers'

describe('published link titles', () => {
  it('keeps the published title of a linked page after a draft rename', async () => {
    const s = setup()
    s.ctx.db.update(sites).set({ primaryDomain: 'example.org' }).where(eq(sites.id, s.ctx.siteId)).run()
    const root = mkdtempSync(join(tmpdir(), 'sb-link-titles-'))
    const handlers = {
      publish: createPublishHandler(createFileReleaseWriter(root, { keep: 10 })),
      send_email: { run: () => ({ skipped: true }) },
      purge_cache: { run: () => ({ skipped: true }) },
    }

    const { page: about } = createPage(s.ctx, s.editor, { title: 'About us', template: 'standard' })
    applyPageOps(s.ctx, s.editor, about.id, 0, [
      { op: 'add_block', block: { type: 'RichText', props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Who we are' }] }] } } } },
    ])
    publishPage(s.ctx, s.admin, about.id)
    while (await runJobsOnce(s.ctx, handlers)) {}

    const aboutPath = getPage(s.ctx, about.id).page.path
    const { page: home } = createPage(s.ctx, s.editor, { title: 'Home', template: 'standard', slug: 'home' })
    applyPageOps(s.ctx, s.editor, home.id, 0, [
      {
        op: 'add_block',
        block: {
          type: 'CallToAction',
          props: { heading: 'Learn more', button: { label: 'About us', href: aboutPath }, tone: 'accent' },
        },
      },
    ])
    publishPage(s.ctx, s.admin2, home.id)
    while (await runJobsOnce(s.ctx, handlers)) {}

    applyPageOps(s.ctx, s.editor, about.id, getPage(s.ctx, about.id).revision, [{ op: 'set_meta', title: 'Secret draft title' }])
    expect(getPage(s.ctx, about.id).page.title).toBe('Secret draft title')
    // Publishing requires a change on the page itself. The link label must still come from B's published version.
    applyPageOps(s.ctx, s.editor, home.id, getPage(s.ctx, home.id).revision, [{ op: 'set_seo', description: 'Welcome' }])

    publishPage(s.ctx, s.admin2, home.id)
    while (await runJobsOnce(s.ctx, handlers)) {}

    const release = currentRelease(s.ctx)!
    const homePath = release.manifest.pages[home.id]!.path
    const html = readFileSync(join(root, 'releases', release.id, htmlPathFor(homePath)), 'utf8')
    expect(html).toContain('>About us</a>')
    expect(html).not.toContain('Secret draft title')

    const site = loadSiteRenderContext(s.ctx, release.manifest)
    expect(site.pagesById[about.id]).toEqual({ path: aboutPath, title: 'About us' })
  })
})
