// Header and footer chrome: install on a non-default site, render, then fall back when the plugin is missing.
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { createDefaultRegistry } from '../../shared/blocks/registry'
import { writeTarGz } from '../../shared/plugins/archive'
import { contentHash } from '../../shared/plugins/hash'
import { coreRangeFor } from '../../shared/plugins/semver'
import { emptyPageDoc } from '../../shared/page'
import { defaultSitePartDoc, type FooterDoc, type HeaderDoc, type MenuDoc } from '../../shared/site-parts'
import { pluginFiles, plugins } from '../../server/db/schema'
import { runJobsOnce } from '../../server/services/jobs'
import { createPage } from '../../server/services/pages'
import { previewHtml } from '../../server/services/draft-preview'
import { installPluginArchive } from '../../server/services/plugins/install'
import { disablePlugin, savePluginCss, savePluginSettings, uninstallPlugin } from '../../server/services/plugins/lifecycle'
import { ensureSitePlugins } from '../../server/services/plugins/load'
import { clearPluginRuntimes, getPluginChromeRuntime, pluginChromeRuntimesFor, setDefaultPluginSite } from '../../server/services/plugins/runtime'
import { createPublishHandler, currentRelease } from '../../server/services/publish'
import { publishPage, publishSitePart } from '../../server/services/publish-now'
import { createFileReleaseWriter } from '../../server/services/release'
import { htmlPathFor, renderPageHtml, type SiteRenderContext } from '../../server/services/render'
import { shareHtml } from '../../server/services/preview-share'
import { createSitePart, editSitePart } from '../../server/services/site-parts'
import { setBlockRegistry } from '../../server/utils/state'
import { setup } from '../helpers'

const temps: string[] = []
const chromeRange = coreRangeFor('0.4.0')

afterEach(() => {
  setDefaultPluginSite(null)
  setBlockRegistry(createDefaultRegistry())
  clearPluginRuntimes()
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const HEADER_HTML = `<header class="chrome-header">
  <a class="home" href="{{site.homeUrl}}">{{site.name}}</a>
  {{#menus.primary}}
    {{#highlight}}<span class="is-highlight">{{label}}</span>{{/highlight}}
    {{#active}}<a class="is-active" href="{{href}}">{{label}}</a>{{/active}}
    {{^active}}<a href="{{href}}">{{label}}</a>{{/active}}
    {{#children}}<a class="child" href="{{href}}">{{label}}</a>{{/children}}
  {{/menus.primary}}
  {{#settings.showTrust}}<p class="trust">{{settings.trustLabel}}</p>{{/settings.showTrust}}
</header>`

const FOOTER_HTML = `<footer class="chrome-footer">
  <p class="charity">{{settings.charityLine}}</p>
  {{#menus.extra}}
    <h2>{{title}}</h2>
    {{#items}}<a href="{{href}}">{{label}}</a>{{/items}}
  {{/menus.extra}}
</footer>`

const mainMenu: MenuDoc = {
  schemaVersion: 1,
  items: [
    { id: 'b_give0001', label: 'Give', target: { type: 'url', url: '/give' }, children: [] },
    { id: 'b_donate01', label: 'Donate', target: { type: 'url', url: '/donate' }, highlight: true, children: [] },
    {
      id: 'b_about001',
      label: 'About',
      target: { type: 'url', url: '/about' },
      children: [{ id: 'b_team0001', label: 'Team', target: { type: 'url', url: '/about/team' } }],
    },
  ],
}

const moreMenu: MenuDoc = {
  schemaVersion: 1,
  items: [{ id: 'b_news0001', label: 'News', target: { type: 'url', url: '/news' }, children: [] }],
}

function chromeDoc(id: string, slot: 'header' | 'footer', extra: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    version: '1.0.0',
    sitebuilder: chromeRange,
    permissions: ['chrome', 'settings'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    slot,
    settings: slot === 'header'
      ? { type: 'object', fields: { showTrust: { type: 'boolean', default: true }, trustLabel: { type: 'string', max: 80, default: 'Registered' } } }
      : { type: 'object', fields: { charityLine: { type: 'string', max: 80, default: 'Charity' } } },
    chrome: slot === 'header' ? { template: 'header.html', css: 'header.css', overHero: true } : { template: 'footer.html', css: 'footer.css' },
    ...(slot === 'header' ? { scripts: ['assets/bar.js'] } : {}),
    ...extra,
  }
}

function packChrome(slot: 'header' | 'footer', id: string) {
  const html = slot === 'header' ? HEADER_HTML : FOOTER_HTML
  const css = slot === 'header' ? '.chrome-header{color:#123456}' : '.chrome-footer{color:#654321}'
  const files = [
    { path: 'plugin.json', bytes: Buffer.from(JSON.stringify(chromeDoc(id, slot))) },
    { path: slot === 'header' ? 'header.html' : 'footer.html', bytes: Buffer.from(html) },
    { path: slot === 'header' ? 'header.css' : 'footer.css', bytes: Buffer.from(css) },
  ]
  if (slot === 'header') files.push({ path: 'assets/bar.js', bytes: Buffer.from('window.harbour=1\n') })
  return writeTarGz(files)
}

function handlersFor(root: string) {
  const writer = createFileReleaseWriter(root, { keep: 10 })
  return {
    publish: createPublishHandler(writer),
    send_email: { run: () => ({ skipped: true }) },
    purge_cache: { run: () => ({ skipped: true }) },
  }
}

async function drain(ctx: ReturnType<typeof setup>['ctx'], handlers: ReturnType<typeof handlersFor>) {
  while (await runJobsOnce(ctx, handlers)) {}
}

function shell(siteId: string, headerPlugin: string | null, footerPlugin: string | null, preview = false): SiteRenderContext {
  const header = { ...(defaultSitePartDoc('header') as HeaderDoc), menuKey: 'main', pluginId: headerPlugin }
  const footer = { ...(defaultSitePartDoc('footer') as FooterDoc), pluginId: footerPlugin, extraMenus: [{ key: 'more', title: 'More links' }] }
  return {
    name: 'Harbour',
    origin: 'https://example.org',
    titlePattern: '{page}',
    allowIndexing: false,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: { id: 'sp_header', doc: header },
    footer: { id: 'sp_footer', doc: footer },
    banner: null,
    menus: { main: { id: 'sp_main', doc: mainMenu }, more: { id: 'sp_more', doc: moreMenu } },
    pagesById: { pg_give: { path: '/give', title: 'Give' } },
    media: {},
    embeds: {},
    pluginChrome: pluginChromeRuntimesFor(siteId),
    preview,
  }
}

async function renderGive(siteId: string, headerPlugin: string | null, footerPlugin: string | null, preview = false) {
  return renderPageHtml({
    doc: emptyPageDoc('Give'),
    pageId: 'pg_give',
    versionId: 'ver_give',
    path: '/give',
    site: shell(siteId, headerPlugin, footerPlugin, preview),
  })
}

describe('chrome plugins on a published page', () => {
  it('draws the header and footer plugins, then falls back when they are turned off', async () => {
    const fallback = setup()
    const site = setup()
    setDefaultPluginSite(fallback.ctx.siteId)
    const root = mkdtempSync(join(tmpdir(), 'sb-chrome-'))
    temps.push(root)
    const handlers = handlersFor(root)

    const header = await installPluginArchive(site.ctx, site.admin, packChrome('header', 'harbour-header'), null, { trustScripts: true })
    const footer = await installPluginArchive(site.ctx, site.admin, packChrome('footer', 'harbour-footer'), null)
    if (header.status !== 'enabled' || footer.status !== 'enabled') throw new Error(`${header.status} ${footer.status}`)
    await savePluginSettings(site.ctx, site.admin, header.id, { showTrust: true, trustLabel: 'Charity 1098765' })
    await savePluginSettings(site.ctx, site.admin, footer.id, { charityLine: 'Registered charity' })
    await savePluginCss(site.ctx, site.admin, header.id, '.extra{color:#abcdef}')
    expect(getPluginChromeRuntime('harbour-header', site.ctx.siteId)?.settings).toMatchObject({ trustLabel: 'Charity 1098765' })
    expect(getPluginChromeRuntime('harbour-header')).toBeUndefined()

    const { page } = createPage(site.ctx, site.editor, { title: 'Give', template: 'standard', slug: 'give' })
    publishPage(site.ctx, site.admin, page.id)
    const mainId = createSitePart(site.ctx, 'menu', 'main', 'Main')
    const moreId = createSitePart(site.ctx, 'menu', 'more', 'More')
    const headerId = createSitePart(site.ctx, 'header', 'header', 'Header')
    const footerId = createSitePart(site.ctx, 'footer', 'footer', 'Footer')
    editSitePart(site.ctx, site.admin, mainId, 0, mainMenu)
    editSitePart(site.ctx, site.admin, moreId, 0, moreMenu)
    editSitePart(site.ctx, site.admin, headerId, 0, { ...(defaultSitePartDoc('header') as HeaderDoc), menuKey: 'main', pluginId: 'harbour-header' })
    editSitePart(site.ctx, site.admin, footerId, 0, { ...(defaultSitePartDoc('footer') as FooterDoc), pluginId: 'harbour-footer', extraMenus: [{ key: 'more', title: 'More links' }] })
    publishSitePart(site.ctx, site.admin, mainId)
    publishSitePart(site.ctx, site.admin, moreId)
    publishSitePart(site.ctx, site.admin, headerId)
    publishSitePart(site.ctx, site.admin, footerId)
    await drain(site.ctx, handlers)

    const releaseId = currentRelease(site.ctx)!.id
    const html = readFileSync(join(root, 'releases', releaseId, htmlPathFor(page.path)), 'utf8')
    expect(html).toMatch(/<header[^>]*data-chrome-plugin="harbour-header"/)
    expect(html).toMatch(/<footer[^>]*data-chrome-plugin="harbour-footer"/)
    expect(html).toContain('class="is-highlight"')
    expect(html).toContain('Donate')
    expect(html).toContain('class="is-active"')
    expect(html).toContain('>Give</a>')
    expect(html).toContain('class="child"')
    expect(html).toContain('Team')
    expect(html).toContain('Charity 1098765')
    expect(html).toContain('Registered charity')
    expect(html).toContain('More links')
    expect(html).toContain('News')
    expect(html).toContain('[data-chrome-plugin="harbour-header"]')
    expect(html).toContain('[data-chrome-plugin="harbour-footer"]')
    expect(html).toContain('#abcdef')
    expect(html).toContain('<script src="/plugins/harbour-header/assets/bar.js" defer></script>')
    expect(html).toContain('/header.js')
    expect(readFileSync(join(root, 'releases', releaseId, 'plugins', 'harbour-header', 'assets', 'bar.js'), 'utf8')).toBe('window.harbour=1\n')

    const preview = await renderGive(site.ctx.siteId, 'harbour-header', 'harbour-footer', true)
    expect(preview.html).toContain('data-chrome-plugin="harbour-header"')
    expect(preview.html).not.toContain('/plugins/harbour-header/')
    expect(previewHtml(html, preview.csp)).not.toContain('/plugins/')
    const shared = shareHtml(html, preview.csp, {
      secret: 'sekret',
      liveOrigin: 'https://example.org',
      pagePaths: new Map(),
      banner: { creatorFirstName: 'Sam', expiresAt: '2026-12-31T00:00:00.000Z', newerDraft: false, pages: [] },
    })
    expect(shared.html).not.toContain('bar.js')

    const unset = await renderGive(site.ctx.siteId, null, null)
    expect(unset.html).not.toContain('data-chrome-plugin')
    expect(unset.html).toContain('class="site-header"')
    expect(unset.html).toContain('class="site-footer"')

    const wrong = await renderGive(site.ctx.siteId, 'harbour-footer', 'harbour-header')
    expect(wrong.html).not.toContain('data-chrome-plugin')
    expect(wrong.html).toContain('class="site-header"')

    await disablePlugin(site.ctx, site.admin, header.id)
    await uninstallPlugin(site.ctx, site.admin, footer.id)
    await drain(site.ctx, handlers)
    const fallenId = currentRelease(site.ctx)!.id
    const fallen = readFileSync(join(root, 'releases', fallenId, htmlPathFor(page.path)), 'utf8')
    expect(fallen).not.toContain('data-chrome-plugin')
    expect(fallen).toContain('class="site-header"')
    expect(fallen).toContain('class="site-footer"')
    expect(fallen).not.toContain('/plugins/harbour-header/')
  })

  it('does not draw another site\'s chrome plugin', async () => {
    const a = setup()
    const b = setup()
    setDefaultPluginSite(a.ctx.siteId)
    const onA = await installPluginArchive(a.ctx, a.admin, packChrome('header', 'other-header'), null, { trustScripts: true })
    const onB = await installPluginArchive(b.ctx, b.admin, packChrome('header', 'harbour-header'), null, { trustScripts: true })
    if (onA.status !== 'enabled' || onB.status !== 'enabled') throw new Error('install failed')
    expect(getPluginChromeRuntime('other-header')?.pluginId).toBe('other-header')
    expect(getPluginChromeRuntime('other-header', b.ctx.siteId)).toBeUndefined()
    expect(getPluginChromeRuntime('harbour-header', b.ctx.siteId)?.slot).toBe('header')

    const own = await renderGive(b.ctx.siteId, 'harbour-header', null)
    expect(own.html).toContain('data-chrome-plugin="harbour-header"')
    const leaked = await renderGive(b.ctx.siteId, 'other-header', null)
    expect(leaked.html).not.toContain('data-chrome-plugin')
    expect(leaked.html).toContain('class="site-header"')
    expect(leaked.html).not.toContain('other-header')
  })

  it('disables a tampered chrome plugin on boot and draws the built-in header', async () => {
    const fallback = setup()
    const site = setup()
    setDefaultPluginSite(fallback.ctx.siteId)
    const installed = await installPluginArchive(site.ctx, site.admin, packChrome('header', 'harbour-header'), null, { trustScripts: true })
    if (installed.status !== 'enabled') throw new Error(installed.status)
    const rows = site.ctx.db.select().from(pluginFiles).where(eq(pluginFiles.pluginId, 'harbour-header')).all()
    const next = rows.map((file) => ({
      path: file.path,
      bytes: file.path === 'header.html' ? Buffer.from('<header><script>alert(1)</script></header>') : Buffer.from(file.bytes),
    }))
    site.ctx.db.update(plugins).set({ contentHash: contentHash(next).hex }).where(eq(plugins.pluginId, 'harbour-header')).run()
    for (const file of next) {
      site.ctx.db.update(pluginFiles).set({
        bytes: file.bytes,
        size: file.bytes.length,
        sha256: createHash('sha256').update(file.bytes).digest('hex'),
      }).where(and(eq(pluginFiles.siteId, site.ctx.siteId), eq(pluginFiles.pluginId, 'harbour-header'), eq(pluginFiles.path, file.path))).run()
    }
    await ensureSitePlugins(site.runtime)
    const row = site.ctx.db.select().from(plugins).where(eq(plugins.pluginId, 'harbour-header')).get()
    expect(row?.status).toBe('disabled')
    expect(getPluginChromeRuntime('harbour-header', site.ctx.siteId)).toBeUndefined()
    const html = await renderGive(site.ctx.siteId, 'harbour-header', null)
    expect(html.html).not.toContain('data-chrome-plugin')
    expect(html.html).toContain('class="site-header"')
  })
})
