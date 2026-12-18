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
import { htmlPathFor, renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { CARD_LAYOUT_CSS } from '../shared/theme-css'
import { runJobsOnce } from '../server/services/jobs'
import { emptyPageDoc } from '../shared/page'
import type { PageListEntry } from '../shared/page-lists'
import { setup } from './helpers'

function site(overrides: Partial<SiteRenderContext> = {}): SiteRenderContext {
  return {
    name: 'Test charity',
    origin: 'https://example.org',
    titlePattern: '{page} | {site}',
    allowIndexing: true,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: null,
    footer: null,
    banner: null,
    menus: {},
    pagesById: {},
    media: {},
    embeds: {},
    ...overrides,
  }
}

function entry(patch: Partial<PageListEntry> & Pick<PageListEntry, 'id' | 'path' | 'title'>): PageListEntry {
  return { pageType: 'standard', description: 'A published line', imageId: null, date: '2026-12-19', tags: [], hideFromLists: false, noindex: false, ...patch }
}

describe('page list rendering', () => {
  it('draws the heading and no cards when nothing is published', async () => {
    const doc = emptyPageDoc('News')
    doc.blocks = [{ id: 'b_list0001', type: 'PageList', v: 1, props: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' } }]
    const rendered = await renderPageHtml({ doc, pageId: 'pg_news', versionId: 'ver_1', path: '/news', site: site(), now: new Date('2026-12-19T12:00:00.000Z') })
    expect(rendered.html).toContain('<h2>Latest</h2>')
    expect(rendered.html).not.toContain('<article')
    expect(rendered.html).not.toContain('Read more')
    expect(rendered.html).not.toContain(CARD_LAYOUT_CSS.trim().slice(0, 40))
  })

  it('makes the title the link, skips a card with no image in overlay, and shows see all', async () => {
    const doc = emptyPageDoc('News')
    doc.blocks = [{
      id: 'b_list0001',
      type: 'PageList',
      v: 1,
      props: {
        heading: 'Latest',
        source: { kind: 'pages', pageIds: ['pg_plain', 'pg_photo'] },
        sort: 'manual',
        layout: 'overlay',
        seeAll: { label: 'All news', href: '/news' },
      },
    }]
    const rendered = await renderPageHtml({
      doc,
      pageId: 'pg_news',
      versionId: 'ver_1',
      path: '/news',
      now: new Date('2026-12-19T12:00:00.000Z'),
      site: site({
        pageCatalog: [
          entry({ id: 'pg_plain', path: '/plain', title: 'No photo', imageId: null }),
          entry({ id: 'pg_photo', path: '/photo', title: 'With photo', imageId: 'med_00000000000000000000000001', description: 'The published line' }),
        ],
      }),
    })
    expect(rendered.html).toContain('>With photo</a>')
    expect(rendered.html).not.toContain('No photo')
    expect(rendered.html).not.toContain('Read more')
    expect(rendered.html).toContain('>All news</a>')
    expect(rendered.html).toContain('The published line')
  })

  it('uses the published title after a draft rename, and the date label pulls in the card sheet', async () => {
    const s = setup()
    s.ctx.db.update(sites).set({ primaryDomain: 'example.org' }).where(eq(sites.id, s.ctx.siteId)).run()
    const root = mkdtempSync(join(tmpdir(), 'sb-page-list-'))
    const handlers = {
      publish: createPublishHandler(createFileReleaseWriter(root, { keep: 10 })),
      send_email: { run: () => ({ skipped: true }) },
      purge_cache: { run: () => ({ skipped: true }) },
    }
    const { page: about } = createPage(s.ctx, s.editor, { title: 'About us', template: 'standard' })
    applyPageOps(s.ctx, s.editor, about.id, 0, [
      { op: 'set_seo', description: 'Who we are' },
      { op: 'set_listing', date: '2026-12-19', tags: ['Winter'] },
      { op: 'add_block', block: { type: 'RichText', props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } } } },
    ])
    publishPage(s.ctx, s.admin, about.id)
    while (await runJobsOnce(s.ctx, handlers)) {}

    const { page: news } = createPage(s.ctx, s.editor, { title: 'News', template: 'standard', slug: 'news' })
    applyPageOps(s.ctx, s.editor, news.id, 0, [
      { op: 'add_block', block: { type: 'PageList', props: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' } } },
    ])
    publishPage(s.ctx, s.admin2, news.id)
    while (await runJobsOnce(s.ctx, handlers)) {}

    applyPageOps(s.ctx, s.editor, about.id, getPage(s.ctx, about.id).revision, [{ op: 'set_meta', title: 'Secret draft title' }])
    applyPageOps(s.ctx, s.editor, news.id, getPage(s.ctx, news.id).revision, [{ op: 'set_seo', description: 'The news page' }])
    publishPage(s.ctx, s.admin2, news.id)
    while (await runJobsOnce(s.ctx, handlers)) {}

    const release = currentRelease(s.ctx)!
    const html = readFileSync(join(root, 'releases', release.id, htmlPathFor(release.manifest.pages[news.id]!.path)), 'utf8')
    expect(html).toContain('>About us</a>')
    expect(html).toContain('Who we are')
    expect(html).toContain('19 December 2026')
    expect(html).toContain('.card-label{margin:0 0 .4rem}')
    expect(html).not.toContain('Secret draft title')
    expect(html).not.toContain('Read more')
    expect(getPage(s.ctx, about.id).page.title).toBe('Secret draft title')
  })

  it('refuses a chosen page that is not on this site', () => {
    const s = setup()
    const { page } = createPage(s.ctx, s.editor, { title: 'News', template: 'standard' })
    expect(() =>
      applyPageOps(s.ctx, s.editor, page.id, 0, [
        { op: 'add_block', block: { type: 'PageList', props: { source: { kind: 'pages', pageIds: ['pg_missing'] }, sort: 'manual' } } },
      ]),
    ).toThrow(/Choose a page on this site/)
  })
})
