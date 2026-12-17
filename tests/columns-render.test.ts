import { existsSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import type { Result } from 'axe-core'
import { chromium } from 'playwright'
import { describe, expect, it } from 'vitest'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../server/services/render'
import { missingMediaIssues } from '../server/services/media'
import type { PluginBlockRuntime } from '../server/services/plugins/runtime'
import { COLUMN_RATIOS, type ColumnRatio } from '../shared/blocks/columns'
import { SAMPLE_MEDIA_ID } from '../shared/blocks/library'
import { createDefaultRegistry, type StoredBlock } from '../shared/blocks/registry'
import { runChecks } from '../shared/checks'
import { COLUMNS_CSS, SK_PRIMITIVES_CSS, SPACE_CSS, TEAM_CSS, darkSectionCss, DEFAULT_THEME_TOKENS } from '../shared/theme-css'
import { collectLinkedPageIds, pageIdByPath } from '../shared/internal-links'
import { emptyPageDoc } from '../shared/page'
import { compileTemplate } from '../shared/plugins/template'
import { richTextFromParagraphs } from '../shared/richtext'
import { setup } from './helpers'

const MISSING_MEDIA = 'med_00000000000000000000000099'
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

function media(id = SAMPLE_MEDIA_ID): MediaCatalogEntry {
  return { id, width: 1280, height: 720, alt: null, decorative: false, status: 'ready', kind: 'image', mime: 'image/jpeg', cropRatios: [] }
}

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
    pagesById: { pg_give: { path: '/give', title: 'Give' } },
    media: { [SAMPLE_MEDIA_ID]: media() },
    mediaComplete: true,
    embeds: {},
    ...overrides,
  }
}

function text(id: string, label: string, extra: Record<string, unknown> = {}): StoredBlock {
  return { id, type: 'RichText', v: 1, props: { content: richTextFromParagraphs([label]), ...extra } }
}

function column(blocks: StoredBlock[], align: 'top' | 'middle' | 'bottom' = 'top') {
  return { align, blocks }
}

function columns(props: Record<string, unknown>, id = 'b_cols01'): StoredBlock {
  return { id, type: 'Columns', v: 1, props }
}

function page(blocks: StoredBlock[]) {
  const doc = emptyPageDoc('Columns')
  doc.blocks = blocks
  return doc
}

function styleOf(html: string): string {
  return html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
}

function colTags(html: string): { col: string; align: string }[] {
  return [...html.matchAll(/<div class="sk-col" data-col="(\d+)" data-align="(top|middle|bottom)">/g)].map((match) => ({
    col: match[1]!,
    align: match[2]!,
  }))
}

function axeDetail(violations: Result[]): string {
  return violations
    .map((violation) => {
      const where = violation.nodes.map((node) => node.target.flat().join(' ')).join(', ')
      return `${violation.id} (${violation.impact}): ${violation.help}${where ? ` [${where}]` : ''}`
    })
    .join('\n')
}

const render = (blocks: StoredBlock[], overrides: Partial<SiteRenderContext> = {}) =>
  renderPageHtml({ doc: page(blocks), pageId: 'pg_cols', versionId: 'ver_1', path: '/columns', site: site(overrides) })

describe('columns render', () => {
  it('draws each ratio in left-to-right order and emits the sheet once', async () => {
    expect(COLUMNS_CSS).not.toMatch(/(^|[{;])\s*order\s*:/)
    for (const [ratio, count] of Object.entries(COLUMN_RATIOS) as [ColumnRatio, number][]) {
      const slots = Array.from({ length: count }, (_, index) => column([text(`b_t${ratio}${index}`, `slot ${index}`)]))
      const rendered = await render([columns({ ratio, columns: slots })])
      const html = rendered.html
      expect(colTags(html).map((tag) => tag.col), ratio).toEqual(slots.map((_, index) => String(index + 1)))
      expect(html.indexOf(`data-ratio="${ratio}"`), ratio).toBeGreaterThan(-1)
      expect(html).toContain('class="section sk-columns sp-s"')
      for (let index = 0; index < count; index++) {
        if (index > 0) expect(html.indexOf(`slot ${index - 1}`), ratio).toBeLessThan(html.indexOf(`slot ${index}`))
      }
      const style = styleOf(html)
      expect(style).toContain(COLUMNS_CSS.trim())
      expect(style.split('.sk-columns{').length - 1).toBe(1)
      expect(style).toContain(SPACE_CSS.trim())
      expect(style).toContain(`[data-ratio="${ratio}"]`)
    }
  })

  it('follows a non-default stack in the DOM and keeps the visual slot on data-col', async () => {
    const rendered = await render([columns({
      ratio: '1:2',
      gap: 'large',
      background: 'dark',
      stack: [1, 0],
      columns: [
        column([text('b_left01', 'Left copy')], 'bottom'),
        column([text('b_right1', 'Right copy')], 'middle'),
      ],
    })])
    const html = rendered.html
    expect(html).toContain('class="section sk-columns sp-l bg-dark"')
    expect(colTags(html)).toEqual([{ col: '2', align: 'middle' }, { col: '1', align: 'bottom' }])
    expect(html.indexOf('Right copy')).toBeLessThan(html.indexOf('Left copy'))
    expect(html).not.toContain('<section class="section sk-columns')
    const style = styleOf(html)
    expect(style).toContain(COLUMNS_CSS.trim())
    expect(style).toContain(darkSectionCss(DEFAULT_THEME_TOKENS).trim())
    expect(COLUMNS_CSS).not.toMatch(/(^|[{;}])\s*order\s*:/)
    expect(COLUMNS_CSS).toContain('.sk-col[data-col]{grid-row:1}')
  })

  it('keeps an empty column in the markup and hides it only below 700px', async () => {
    const rendered = await render([columns({
      columns: [column([text('b_only01', 'Only')]), column([])],
    })])
    expect(rendered.html).toContain('<div class="sk-col" data-col="2" data-align="top"></div>')
    expect(rendered.html).toContain('Only')
    expect(COLUMNS_CSS).toContain('.sk-col:empty{display:none}')
    expect(COLUMNS_CSS).toContain('@media (min-width:700px){')
    expect(COLUMNS_CSS).toContain('.sk-col:empty{display:block}')
  })

  it('omits the sheet when the page has no Columns section', async () => {
    const rendered = await render([text('b_plain1', 'Hello')])
    expect(rendered.html).not.toContain('sk-columns')
    expect(rendered.html).not.toContain('sk-col')
    expect(styleOf(rendered.html)).not.toContain(COLUMNS_CSS.trim())
    expect(styleOf(rendered.html)).not.toContain(SPACE_CSS.trim())
  })

  it('gives a nested child its type CSS, glass tint, section CSS and media', async () => {
    const photo = { media: SAMPLE_MEDIA_ID, alt: 'Alex at the door' }
    const team: StoredBlock = {
      id: 'b_team01',
      type: 'Team',
      v: 1,
      props: { background: 'warm', people: [{ name: 'Alex', photo }] },
    }
    const cards: StoredBlock = {
      id: 'b_cards1',
      type: 'CardGrid',
      v: 1,
      props: { cards: [{ title: 'Bread', text: 'Daily', link: { label: 'Fund this work', href: '/give' } }] },
    }
    const note: StoredBlock = { id: 'b_css001', type: 'RichText', v: 1, css: 'p{color:#abc123}', props: { content: richTextFromParagraphs(['Noted']) } }
    const plugin: StoredBlock = { id: 'b_plug01', type: 'hello-note/Note', v: 1, props: { heading: 'Hello' } }
    const custom: StoredBlock = { id: 'b_html01', type: 'CustomHtml', v: 1, props: { html: '<p id="nested-html">Inside</p>' } }
    const block = columns({
      stack: [1, 0],
      columns: [
        column([team, note, plugin, custom]),
        column([cards]),
      ],
    })
    const runtime: PluginBlockRuntime = {
      storedType: 'hello-note/Note',
      pluginId: 'hello-note',
      css: '.note{color:#0a1b2c}',
      head: [{ tag: 'meta', name: 'theme-color', content: '#112233' }],
      csp: { img: [], frame: [], connect: [], font: [] },
      settings: {},
      computed: [],
      render: compileTemplate('<p class="note">Hello</p>', { fields: [], computed: [] }),
    }
    const glass = { enabled: true, types: { CardGrid: { tint: '#112233' } } }
    const rendered = await render([block], {
      componentCss: { CardGrid: 'h3{color:#123456}', Team: 'h3{color:#654321}' },
      glass,
      pluginBlocks: { 'hello-note/Note': runtime },
      customCode: { headHtml: null },
    })
    const html = rendered.html
    const style = styleOf(html)
    expect(colTags(html).map((tag) => tag.col)).toEqual(['2', '1'])
    expect(html.indexOf('Bread')).toBeLessThan(html.indexOf('Alex'))
    expect(style).toContain(TEAM_CSS.trim())
    expect(style).toContain(SK_PRIMITIVES_CSS.trim())
    expect(style).toContain('.bg-warm{background:')
    expect(style).toContain('[data-sb-type="CardGrid"]{--sk-glass-tint:#112233}')
    expect(style).toContain('#123456')
    expect(style).toContain('#654321')
    expect(style.indexOf('[data-sb-type="CardGrid"]{--sk-glass-tint:#112233}')).toBeLessThan(style.indexOf('#123456'))
    expect(html).toContain('data-sb-type="CardGrid"')
    expect(html).toContain('data-sb-type="Team"')
    expect(html).toContain('data-glass="card"')
    expect(html).toContain('data-sb-css="b_css001"')
    expect(style).toContain('#abc123')
    expect(html).toContain('data-sb-plugin="hello-note/Note"')
    expect(style).toContain('#0a1b2c')
    expect(html).toContain('<meta name="theme-color" content="#112233">')
    expect(html).toContain('id="nested-html"')
    expect(rendered.deps.media).toContain(SAMPLE_MEDIA_ID)
    expect(rendered.deps.linkedPageIds).toContain('pg_give')
    expect(collectLinkedPageIds(page([block]), pageIdByPath({ pg_give: { path: '/give' } }), 'https://example.org')).toEqual(['pg_give'])
    expect(html).not.toContain('rel="preload"')

    const quiet = await render([block])
    expect(styleOf(quiet.html)).not.toContain('sk-glass-tint')
    expect(quiet.html).not.toContain('data-glass')
    expect(quiet.html).not.toContain('nested-html')
    expect(quiet.html).not.toContain('data-sb-plugin')
  })

  it('marks the container and each child in a preview', async () => {
    const rendered = await render([columns({ columns: [column([text('b_child1', 'Child')]), column([])] })], { preview: true })
    expect(rendered.html).toContain('data-block-id="b_cols01"')
    expect(rendered.html).toContain('data-block-id="b_child1"')
  })

  it('warns when a plugin section sits only inside a column', () => {
    const missing: StoredBlock = { id: 'b_miss01', type: 'missing/Widget', v: 1, props: {} }
    const doc = page([columns({ columns: [column([missing]), column([])] })])
    const checks = runChecks(doc, createDefaultRegistry(), null)
    expect(checks.warnings).toContainEqual({
      path: 'blocks.0.props.columns.0.blocks.0.type',
      message: 'Plugin missing. This section is left out of the published page.',
    })
  })

  it('reports media used only inside a column', () => {
    const s = setup()
    const image: StoredBlock = { id: 'b_img001', type: 'Image', v: 1, props: { image: { media: MISSING_MEDIA, alt: 'A door' } } }
    const doc = page([columns({ columns: [column([image]), column([])] })])
    const issues = missingMediaIssues(s.ctx, doc)
    expect(issues.map((issue) => issue.path)).toContain('blocks.0.props.columns.0.blocks.0.props.image')
  })

  it.skipIf(!existsSync('/opt/google/chrome/chrome'))('passes axe and the reading order is the stack', async () => {
    const rendered = await render([columns({
      ratio: '1:1',
      stack: [1, 0],
      columns: [
        column([text('b_second', 'Read second')]),
        column([text('b_first1', 'Read first')]),
      ],
    })])
    expect(colTags(rendered.html)).toEqual([{ col: '2', align: 'top' }, { col: '1', align: 'top' }])
    expect(rendered.html.indexOf('Read first')).toBeLessThan(rendered.html.indexOf('Read second'))

    const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] })
    try {
      const context = await browser.newContext()
      const page = await context.newPage()
      await page.setContent(rendered.html, { waitUntil: 'load' })
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      const serious = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      expect(axeDetail(serious), 'serious/critical axe violations').toBe('')
      expect(axeDetail(results.violations), 'axe violations').toBe('')
      const reading = await page.locator('.sk-col').allTextContents()
      expect(reading.map((text) => text.trim())).toEqual(['Read first', 'Read second'])
    } finally {
      await browser.close()
    }
  }, 60_000)
})
