import { describe, expect, it } from 'vitest'
import { sitePartChecks } from '../server/services/site-parts/draft'
import { renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { createSitePart, editSitePart } from '../server/services/site-parts'
import { emptyPageDoc } from '../shared/page'
import { NAV_CTA_CSS } from '../shared/theme-css'
import { defaultSitePartDoc, sitePartLinks, validateSitePartDoc, type FooterDoc, type HeaderDoc, type MenuDoc } from '../shared/site-parts'
import { setup } from './helpers'

const page = { type: 'page' as const, pageId: 'pg_about' }
const url = { type: 'url' as const, url: '/about' }

function menu(items: MenuDoc['items']): MenuDoc {
  return { schemaVersion: 1, items }
}

describe('menu, header and footer additives', () => {
  it('keeps a stored menu, header and footer valid, and accepts the new fields', () => {
    const legacyMenu = { schemaVersion: 1, items: [{ id: 'b_home0001', label: 'Home', target: url }] }
    const parsedMenu = validateSitePartDoc('menu', legacyMenu)
    expect(parsedMenu.ok).toBe(true)
    if (!parsedMenu.ok) return
    expect(parsedMenu.doc.items[0]!.highlight).toBeUndefined()
    expect(parsedMenu.doc.items[0]!.target).toEqual(url)

    const legacyHeader = validateSitePartDoc('header', { schemaVersion: 1, menuKey: 'main' })
    const legacyFooter = validateSitePartDoc('footer', { schemaVersion: 1, linksMenuKey: 'main' })
    expect(legacyHeader.ok && legacyFooter.ok).toBe(true)
    if (!legacyHeader.ok || !legacyFooter.ok) return
    expect(legacyHeader.doc.utilityMenuKey).toBeUndefined()
    expect(legacyHeader.doc.pluginId).toBeUndefined()
    expect(legacyFooter.doc.extraMenus).toBeUndefined()
    expect(legacyFooter.doc.pluginId).toBeUndefined()

    const highlighted = validateSitePartDoc('menu', menu([{ id: 'b_give0001', label: 'Give', target: url, highlight: true, children: [] }]))
    expect(highlighted.ok).toBe(true)
    if (!highlighted.ok) return
    expect(highlighted.doc.items[0]!.highlight).toBe(true)

    const dropdown = validateSitePartDoc('menu', menu([{ id: 'b_about001', label: 'About us', target: null, children: [{ id: 'b_team0001', label: 'Team', target: page }] }]))
    expect(dropdown.ok).toBe(true)
    const omitted = validateSitePartDoc('menu', menu([{ id: 'b_about001', label: 'About us', children: [{ id: 'b_team0001', label: 'Team', target: url }] }]))
    expect(omitted.ok).toBe(true)

    const leafNull = validateSitePartDoc('menu', menu([{ id: 'b_home0001', label: 'Home', target: null, children: [] }]))
    const leafMissing = validateSitePartDoc('menu', { schemaVersion: 1, items: [{ id: 'b_home0001', label: 'Home' }] })
    expect(leafNull.ok || leafMissing.ok).toBe(false)
    if (!leafNull.ok) expect(leafNull.issues.some((issue) => issue.message === 'Add a link, or give this item sub-items.')).toBe(true)
    if (!leafMissing.ok) expect(leafMissing.issues.some((issue) => issue.message === 'Add a link, or give this item sub-items.')).toBe(true)

    expect(validateSitePartDoc('header', { schemaVersion: 1, utilityMenuKey: 'tools', pluginId: 'hdr-classic' }).ok).toBe(true)
    expect(validateSitePartDoc('header', { schemaVersion: 1, utilityMenuKey: null, pluginId: null }).ok).toBe(true)
    expect(validateSitePartDoc('header', { schemaVersion: 1, utilityMenuKey: '' }).ok).toBe(false)
    expect(validateSitePartDoc('header', { schemaVersion: 1, pluginId: 'x'.repeat(129) }).ok).toBe(false)

    const extras = validateSitePartDoc('footer', {
      schemaVersion: 1,
      pluginId: 'ftr-columns',
      extraMenus: [
        { key: 'a', title: 'Visit' },
        { key: 'b' },
        { key: 'c', title: '' },
        { key: 'd', title: 'x'.repeat(60) },
      ],
    })
    expect(extras.ok).toBe(true)
    expect(validateSitePartDoc('footer', { schemaVersion: 1, extraMenus: [1, 2, 3, 4, 5].map((n) => ({ key: `m${n}` })) }).ok).toBe(false)
    expect(validateSitePartDoc('footer', { schemaVersion: 1, extraMenus: [{ key: 'x'.repeat(65) }] }).ok).toBe(false)
    expect(validateSitePartDoc('footer', { schemaVersion: 1, extraMenus: [{ key: 'ok', title: 'x'.repeat(61) }] }).ok).toBe(false)
    expect(validateSitePartDoc('footer', { schemaVersion: 1, pluginId: null }).ok).toBe(true)
  })

  it('skips a menu item with no target when listing links', () => {
    const doc = validateSitePartDoc('menu', menu([
      { id: 'b_about001', label: 'About us', target: null, children: [{ id: 'b_team0001', label: 'Team', target: page }] },
      { id: 'b_give0001', label: 'Give', target: url, highlight: true, children: [] },
    ]))
    expect(doc.ok).toBe(true)
    if (!doc.ok) return
    expect(sitePartLinks('menu', doc.doc).map((link) => link.path)).toEqual(['items.0.children.0.target', 'items.1.target'])
  })

  it('warns when a utility menu or extra column names a menu that is not there, and stays quiet about the old keys', () => {
    const s = setup()
    createSitePart(s.ctx, 'menu', 'main', 'Main menu')
    const headerId = createSitePart(s.ctx, 'header', 'header', 'Header')
    const footerId = createSitePart(s.ctx, 'footer', 'footer', 'Footer')
    const header = defaultSitePartDoc('header') as HeaderDoc
    const footer = defaultSitePartDoc('footer') as FooterDoc

    const missingUtility = editSitePart(s.ctx, s.admin, headerId, 0, { ...header, utilityMenuKey: 'nope', menuKey: 'also-missing' })
    expect(missingUtility.warnings).toEqual([{ path: 'utilityMenuKey', message: 'There is no menu called "nope".' }])

    const present = editSitePart(s.ctx, s.admin, headerId, missingUtility.revision, { ...header, utilityMenuKey: 'main', pluginId: 'hdr-classic' })
    expect(present.warnings.filter((warning) => warning.path === 'utilityMenuKey')).toEqual([])
    expect(present.doc).toMatchObject({ utilityMenuKey: 'main', pluginId: 'hdr-classic', menuKey: 'main' })

    const missingExtra = editSitePart(s.ctx, s.admin, footerId, 0, { ...footer, linksMenuKey: 'gone', legalMenuKey: 'also-gone', extraMenus: [{ key: 'nope', title: 'More' }, { key: 'main' }] })
    expect(missingExtra.warnings).toEqual([{ path: 'extraMenus.0.key', message: 'There is no menu called "nope".' }])
    expect(sitePartChecks(s.ctx, 'footer', missingExtra.doc).warnings.map((warning) => warning.path)).toEqual(['extraMenus.0.key'])
  })
})

function renderSite(menuDoc: MenuDoc, extra: Partial<SiteRenderContext> = {}) {
  const site: SiteRenderContext = {
    name: 'Example charity',
    origin: 'https://example.org',
    titlePattern: '{page} | {site}',
    allowIndexing: true,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: { id: 'sp_header', doc: { ...(defaultSitePartDoc('header') as HeaderDoc), menuKey: 'main' } },
    footer: { id: 'sp_footer', doc: { ...(defaultSitePartDoc('footer') as FooterDoc), legalMenuKey: 'main' } },
    banner: null,
    menus: { main: { id: 'sp_menu', doc: menuDoc } },
    pagesById: {},
    media: {},
    embeds: {},
    ...extra,
  }
  return renderPageHtml({ doc: emptyPageDoc('Home'), pageId: 'pg_home', versionId: 'ver_1', path: '/', site })
}

describe('rendering a dropdown-only parent and a highlighted item', () => {
  const doc = menu([
    { id: 'b_about001', label: 'About us', target: null, children: [{ id: 'b_team0001', label: 'Team', target: url }] },
    { id: 'b_give0001', label: 'Give', target: { type: 'url', url: '/give' }, highlight: true, children: [] },
  ])

  it('does not emit an empty or undefined href, and accents only the highlighted item', async () => {
    const rendered = await renderSite(doc)
    expect(rendered.html).not.toContain('href="undefined"')
    expect(rendered.html).not.toContain('href=""')
    expect(rendered.html).toMatch(/<summary>About us/)
    expect(rendered.html).not.toMatch(/<a[^>]*>About us<\/a>/)
    expect(rendered.html).toContain('<a class="nav-cta" href="/give">Give</a>')
    expect(rendered.html).toContain('href="/about">Team</a>')
    expect(rendered.html).toContain(NAV_CTA_CSS.trim())
    const legal = rendered.html.match(/<nav aria-label="Legal">[\s\S]*?<\/nav>/)?.[0] ?? ''
    expect(legal).toContain('>About us<')
    expect(legal).not.toContain('href="undefined"')
    expect(legal).toContain('href="/give"')
  })

  it('leaves the style tag unchanged when no item is highlighted and every item has a link', async () => {
    const plain = menu([{ id: 'b_home0001', label: 'Home', target: { type: 'url', url: '/' }, children: [] }])
    const rendered = await renderSite(plain, { footer: null })
    expect(rendered.html).not.toContain('nav-cta')
    expect(rendered.html).not.toContain('href="undefined"')
    expect(rendered.html).toContain('<a href="/">Home</a>')
  })
})
