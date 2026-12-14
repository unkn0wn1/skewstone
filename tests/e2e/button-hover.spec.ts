import { expect, test, type Locator, type Page } from 'playwright/test'
import { defaultBrandDoc } from '../../shared/brand'
import { emptyPageDoc } from '../../shared/page'
import { defaultSitePartDoc, type HeaderDoc, type MenuDoc } from '../../shared/site-parts'
import { SHOWCASE_SHAPE } from '../../shared/showcase-look'
import { renderPageHtml, type SiteRenderContext } from '../../server/services/render'
import {
  DEFAULT_BRAND_SHAPE,
  SHAPE_CONTROLS,
  SHAPE_CORNERS,
  SHAPE_DENSITIES,
  SHAPE_HEADINGS,
  SHAPE_IMAGES,
  SHAPE_SCALES,
  SHAPE_SHADOWS,
  type BrandShape,
} from '../../shared/theme-css'

const ACCENT = '181,71,29,255'
/** --surface is color-mix(paper 25%, white), so #fffaf3 lands on 255,254,252. */
const SURFACE = '255,254,252,255'
const INK = '31,27,22,255'
const CLEAR = '0,0,0,0'

const menu: MenuDoc = {
  schemaVersion: 1,
  items: [{ id: 'b_home0001', label: 'Home', target: { type: 'url', url: '/' }, children: [] }],
}

function browserHtml(html: string): string {
  return html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '')
}

function site(theme: 'default' | 'showcase', shape: BrandShape, glass = false, withHeader = true): SiteRenderContext {
  const header = defaultSitePartDoc('header') as HeaderDoc
  return {
    name: 'Test charity',
    origin: 'https://example.org',
    titlePattern: '{page} | {site}',
    allowIndexing: true,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: withHeader
      ? {
        id: 'sp_header',
        doc: { ...header, style: 'simple', menuKey: 'main', cta: { label: 'Header donate', target: { type: 'url', url: 'https://example.org/donate' } } },
      }
      : null,
    footer: null,
    banner: null,
    menus: { main: { id: 'sp_menu', doc: menu } },
    pagesById: {},
    media: {},
    mediaComplete: true,
    embeds: {},
    brand: { ...defaultBrandDoc(), theme, shape },
    ...(glass ? { glass: { enabled: true, types: {} } } : {}),
  }
}

function pageDoc() {
  const doc = emptyPageDoc('Appeal')
  doc.blocks = [
    { id: 'b_hero0001', type: 'Hero', v: 1, props: { heading: 'Open', subheading: 'A cover.', cta: { label: 'Hero give', href: '#donate' } } },
    { id: 'b_group001', type: 'ButtonGroup', v: 1, props: { buttons: [{ label: 'Plain give', href: '#donate' }] } },
    { id: 'b_dark0001', type: 'ButtonGroup', v: 1, props: { buttons: [{ label: 'Dark give', href: '#donate' }], background: 'dark' } },
    { id: 'b_bandpri1', type: 'CallToAction', v: 1, props: { heading: 'Primary band', button: { label: 'Band primary', href: '#donate' }, layout: 'band', tone: 'primary' } },
    { id: 'b_bandneu1', type: 'CallToAction', v: 1, props: { heading: 'Neutral band', button: { label: 'Band neutral', href: '#donate' }, layout: 'band', tone: 'neutral' } },
    { id: 'b_bandacc1', type: 'CallToAction', v: 1, props: { heading: 'Accent band', button: { label: 'Band accent', href: '#donate' }, layout: 'band', tone: 'accent' } },
    { id: 'b_split001', type: 'CallToAction', v: 1, props: { heading: 'Accent split', button: { label: 'Split accent', href: '#donate' }, layout: 'split', tone: 'accent' } },
    { id: 'b_panel001', type: 'CallToAction', v: 1, props: { heading: 'Accent panel', button: { label: 'Panel accent', href: '#donate' }, layout: 'panel', tone: 'accent' } },
    { id: 'b_cards001', type: 'CardGrid', v: 1, props: { cards: [{ title: 'Adopt', text: 'A home.', link: { label: 'Card link', href: '/adopt' } }] } },
    { id: 'b_team0001', type: 'Team', v: 1, props: { people: [{ name: 'Alex', link: { label: 'Team link', href: '/alex' } }] } },
    { id: 'b_price001', type: 'Pricing', v: 1, props: { items: [{ name: 'Visit', price: '£10', cta: { label: 'Price book', href: '/book' } }] } },
    {
      id: 'b_therm001',
      type: 'MatchThermometer',
      v: 1,
      props: {
        heading: 'Match',
        currency: '$',
        goal: 100,
        raised: 10,
        matched: 10,
        donors: 2,
        matchCap: 50,
        endsAt: '2027-06-01T00:00:00.000Z',
        endLabel: 'June',
        cta: { label: 'Thermo give', href: '#donate' },
      },
    },
    { id: 'b_matchpr1', type: 'MatchBanner', v: 1, props: { message: 'Matched.', endDate: '2027-06-01', hideWhenPassed: false, tone: 'primary', cta: { label: 'Match primary', href: '#donate' } } },
    { id: 'b_matchac1', type: 'MatchBanner', v: 1, props: { message: 'Matched.', endDate: '2027-06-01', hideWhenPassed: false, tone: 'accent', cta: { label: 'Match accent', href: '#donate' } } },
  ]
  return doc
}

async function open(page: Page, theme: 'default' | 'showcase', shape: BrandShape, glass = false) {
  const rendered = await renderPageHtml({ doc: pageDoc(), pageId: 'pg_appeal', versionId: 'ver_1', path: '/', site: site(theme, shape, glass) })
  await page.setContent(browserHtml(rendered.html), { waitUntil: 'load' })
  // The button transition is 150ms. Reading at the first frame still shows the resting colour.
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none !important}' })
}

async function paint(page: Page, locator: Locator) {
  const read = () => locator.evaluate((el) => {
    const channels = (value: string) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      const ctx = canvas.getContext('2d')
      if (!ctx) return value
      ctx.fillStyle = '#010101'
      ctx.fillStyle = value
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      return `${r},${g},${b},${a}`
    }
    const style = getComputedStyle(el)
    return { background: channels(style.backgroundColor), color: channels(style.color), transform: style.transform }
  })
  await page.mouse.move(0, 0)
  const rest = await read()
  await locator.scrollIntoViewIfNeeded()
  await locator.hover()
  const hover = await read()
  return { rest, hover }
}

function link(page: Page, name: string) {
  if (name === 'Header donate') return page.locator('a.cta-btn:not(.nav-donate-wide)')
  return page.locator('a').filter({ hasText: new RegExp(`^${name}$`) })
}

test('hover still changes a button background, and an accent call to action stays surface', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await open(page, 'default', DEFAULT_BRAND_SHAPE, true)

  for (const name of ['Header donate', 'Hero give', 'Plain give', 'Dark give', 'Band primary', 'Band neutral', 'Card link', 'Team link', 'Price book', 'Thermo give']) {
    const colours = await paint(page, link(page, name))
    expect(colours.rest.background, name).toBe(ACCENT)
    expect(colours.hover.background, name).not.toBe(colours.rest.background)
    expect(colours.hover.background, name).not.toBe(SURFACE)
    expect(colours.hover.transform, name).not.toBe('none')
  }

  for (const name of ['Band accent', 'Split accent', 'Panel accent', 'Match primary', 'Match accent']) {
    const colours = await paint(page, link(page, name))
    expect(colours.rest.background, name).toBe(SURFACE)
    expect(colours.hover.background, name).toBe(SURFACE)
    expect(colours.rest.color, name).toBe(INK)
    expect(colours.hover.color, name).toBe(INK)
    expect(colours.hover.transform, name).not.toBe('none')
  }

  await link(page, 'Header donate').evaluate((el) => el.setAttribute('data-glass-ready', ''))
  await link(page, 'Band accent').evaluate((el) => el.setAttribute('data-glass-ready', ''))
  for (const name of ['Header donate', 'Band accent']) {
    const colours = await paint(page, link(page, name))
    expect(colours.rest.background, name).toBe(CLEAR)
    expect(colours.hover.background, name).toBe(CLEAR)
  }
})

test('showcase cards keep their own hover, and other buttons still darken', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await open(page, 'showcase', SHOWCASE_SHAPE)

  for (const name of ['Card link', 'Team link']) {
    const colours = await paint(page, link(page, name))
    expect(colours.rest.background, name).toBe(CLEAR)
    expect(colours.hover.background, name).toBe(CLEAR)
    expect(colours.rest.color, name).toBe(ACCENT)
    expect(colours.hover.color, name).not.toBe(colours.rest.color)
    expect(colours.hover.transform, name).toBe('none')
  }

  for (const name of ['Header donate', 'Hero give', 'Plain give', 'Dark give', 'Band primary', 'Price book', 'Thermo give']) {
    const colours = await paint(page, link(page, name))
    expect(colours.rest.background, name).toBe(ACCENT)
    expect(colours.hover.background, name).not.toBe(colours.rest.background)
  }

  const accent = await paint(page, link(page, 'Split accent'))
  expect(accent.rest.background).toBe(SURFACE)
  expect(accent.hover.background).toBe(SURFACE)
})

test('every brand shape axis still darkens a plain button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const axes: [keyof BrandShape, readonly string[]][] = [
    ['corners', SHAPE_CORNERS],
    ['controls', SHAPE_CONTROLS],
    ['shadow', SHAPE_SHADOWS],
    ['density', SHAPE_DENSITIES],
    ['scale', SHAPE_SCALES],
    ['headings', SHAPE_HEADINGS],
    ['images', SHAPE_IMAGES],
  ]
  for (const [axis, values] of axes) {
    for (const value of values) {
      const shape: BrandShape = { ...DEFAULT_BRAND_SHAPE, [axis]: value }
      const doc = emptyPageDoc('Shape')
      doc.blocks = [{ id: 'b_group001', type: 'ButtonGroup', v: 1, props: { buttons: [{ label: 'Shape give', href: '#donate' }] } }]
      const rendered = await renderPageHtml({
        doc,
        pageId: 'pg_shape',
        versionId: 'ver_1',
        path: '/',
        site: site('default', shape, false, false),
      })
      await page.setContent(browserHtml(rendered.html), { waitUntil: 'load' })
      await page.addStyleTag({ content: '*,*::before,*::after{transition:none !important}' })
      const colours = await paint(page, link(page, 'Shape give'))
      expect(colours.rest.background, `${axis}=${value}`).toBe(ACCENT)
      expect(colours.hover.background, `${axis}=${value}`).not.toBe(colours.rest.background)
    }
  }
})
