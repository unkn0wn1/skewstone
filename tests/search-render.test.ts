import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { jobs, sites } from '../server/db/schema'
import { previewHtml } from '../server/services/draft-preview'
import { runJobsOnce } from '../server/services/jobs'
import { createPublishHandler, currentRelease } from '../server/services/publish'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { publishPage } from '../server/services/publish-now'
import { createFileReleaseWriter, readCurrentReleaseId } from '../server/services/release'
import { htmlPathFor, renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { updateSettings } from '../server/services/settings'
import { SEARCH_CHROME_CSS, SEARCH_CSS } from '../shared/theme-css'
import { AppError } from '../server/services/errors'
import { IMG, setup } from './helpers'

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

const searchBlock = { id: 'b_search1', type: 'Search' as const, v: 1, props: { heading: 'Search', buttonLabel: 'Search' } }

describe('search section HTML', () => {
  it('draws the box and the script only when search is on and this is not a preview', async () => {
    const { emptyPageDoc } = await import('../shared/page')
    const doc = emptyPageDoc('Search')
    doc.blocks = [searchBlock]
    const off = await renderPageHtml({ doc, pageId: 'pg_find', versionId: 'ver_1', path: '/search', site: site() })
    expect(off.html).toContain('data-search-root')
    expect(off.html).toContain('Search runs in your browser')
    expect(off.html).not.toContain('src="/search.js"')
    expect(off.html).toContain(SEARCH_CSS.trim())
    expect(off.csp).not.toContain('wasm-unsafe-eval')

    const on = await renderPageHtml({
      doc,
      pageId: 'pg_find',
      versionId: 'ver_1',
      path: '/search',
      site: site({ search: { enabled: true, targetPath: '/search' }, header: { id: 'sp_h', doc: { schemaVersion: 1, style: 'simple', menuKey: 'main', cta: null, utility: null, appearance: 'light', overHero: false, search: true } }, menus: { main: { id: 'sp_m', doc: { schemaVersion: 1, items: [{ id: 'mi_1', label: 'Home', target: { type: 'url', url: '/' }, children: [] }] } } } }),
    })
    expect(on.html).toContain('src="/search.js"')
    expect(on.html).toContain('action="/search"')
    expect(on.html).toContain('site-search-bar')
    expect(on.html).toContain('site-search-drawer')
    expect(on.html).toContain(SEARCH_CHROME_CSS.trim())
    expect(on.html).not.toContain('innerHTML')

    const preview = await renderPageHtml({ doc, pageId: 'pg_find', versionId: 'ver_1', path: '/search', site: site({ preview: true, search: { enabled: true, targetPath: '/search' } }) })
    expect(preview.html).not.toContain('src="/search.js"')
    expect(previewHtml(on.html, on.csp)).not.toContain('src="/search.js"')
  })
})

describe('search release files', () => {
  it('writes the index when search is on, the script when a page has the section, and purges the search tag', async () => {
    const s = setup()
    const root = mkdtempSync(join(tmpdir(), 'sb-search-'))
    const writer = createFileReleaseWriter(root, { keep: 10 })
    const handlers = { publish: createPublishHandler(writer), send_email: { run: () => ({ skipped: true }) }, purge_cache: { run: () => ({ skipped: true }) } }
    const { page } = createPage(s.ctx, s.editor, { title: 'Home', template: 'standard' })
    applyPageOps(s.ctx, s.editor, page.id, 0, [{ op: 'add_block', block: { type: 'Hero', props: { heading: 'Hello spaniel', image: IMG } } }])
    publishPage(s.ctx, s.admin, page.id)
    while (await runJobsOnce(s.ctx, handlers)) {}
    const first = readCurrentReleaseId(root)!
    expect(existsSync(join(root, 'releases', first, 'search', 'index.json'))).toBe(false)
    const firstPurge = s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'purge_cache')).all().at(-1)
    expect((firstPurge?.payload as { tags: string[] }).tags).not.toContain('search')

    expect(() => updateSettings(s.ctx, s.editor, { search: { enabled: true } })).toThrow(AppError)
    expect(() => updateSettings(s.ctx, s.publisher, { search: { enabled: true } })).toThrow(AppError)
    updateSettings(s.ctx, s.admin, { search: { enabled: true } })
    while (await runJobsOnce(s.ctx, handlers)) {}
    const second = currentRelease(s.ctx)!.id
    const index = JSON.parse(readFileSync(join(root, 'releases', second, 'search', 'index.json'), 'utf8')) as { v: number; pages: { path: string; text: string }[] }
    expect(index.v).toBe(1)
    expect(index.pages.some((row) => row.text.includes('spaniel'))).toBe(true)
    expect(existsSync(join(root, 'releases', second, 'search.js'))).toBe(false)
    expect(readFileSync(join(root, 'releases', second, 'cache-tags.map'), 'utf8')).toContain('"/search/index.json"')
    const onPurge = s.ctx.db.select().from(jobs).where(eq(jobs.kind, 'purge_cache')).all().at(-1)
    expect((onPurge?.payload as { tags: string[] }).tags).toContain('search')

    applyPageOps(s.ctx, s.editor, page.id, getPage(s.ctx, page.id).revision, [{ op: 'add_block', block: searchBlock }])
    publishPage(s.ctx, s.admin, page.id)
    while (await runJobsOnce(s.ctx, handlers)) {}
    const third = readCurrentReleaseId(root)!
    const html = readFileSync(join(root, 'releases', third, htmlPathFor(getPage(s.ctx, page.id).page.path)), 'utf8')
    expect(html).toContain('src="/search.js"')
    expect(existsSync(join(root, 'releases', third, 'search.js'))).toBe(true)
    const indexed = JSON.parse(readFileSync(join(root, 'releases', third, 'search', 'index.json'), 'utf8')) as { pages: { text: string }[] }
    expect(indexed.pages[0]?.text ?? '').not.toContain('Search')

    updateSettings(s.ctx, s.admin, { search: { enabled: false } })
    while (await runJobsOnce(s.ctx, handlers)) {}
    const fourth = readCurrentReleaseId(root)!
    expect(existsSync(join(root, 'releases', fourth, 'search', 'index.json'))).toBe(false)
    expect(existsSync(join(root, 'releases', fourth, 'search.js'))).toBe(false)
    expect(s.ctx.db.select().from(sites).where(eq(sites.id, s.ctx.siteId)).get()).toBeTruthy()
  })

  it('refuses the search flag on the public demo', () => {
    const s = setup()
    process.env.SITEBUILDER_DEMO_MODE = '1'
    try {
      expect(() => updateSettings(s.ctx, s.admin, { search: { enabled: true } })).toThrow(/site search/)
    } finally {
      delete process.env.SITEBUILDER_DEMO_MODE
    }
  })
})
