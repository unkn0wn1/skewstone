import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fieldsForBlock, visibleFieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { FAQ } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { emptyPageDoc } from '../shared/page'
import { richTextFromParagraphs } from '../shared/richtext'
import { FAQ_COLUMNS_CSS, SK_PRIMITIVES_CSS } from '../shared/theme-css'
import { SECTION_CASES, SECTION_NOW, SECTION_RENDER } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any
const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/sections-default')

const items = [
  { question: 'Is my gift tax deductible?', answer: richTextFromParagraphs(['Yes, in the US.']) },
  { question: 'Can I give monthly?', answer: richTextFromParagraphs(['Yes. The form has a monthly option.']) },
]

function faqDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_faqcols', type: 'FAQ', v: 1, props }]
  return doc
}

function styleOf(html: string): string {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (style === undefined) throw new Error('missing style tag')
  return style
}

function jsonLd(html: string): string {
  return html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? ''
}

/** One class, or one class and one element, and no id. :where() adds nothing. */
function specificity(selector: string): [number, number, number] {
  const bare = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '')
  const ids = (bare.match(/#[\w-]+/g) ?? []).length
  const classes = (bare.match(/\.[\w-]+/g) ?? []).length
  const pseudos = (bare.match(/:(?!where\b)[\w-]+(\([^)]*\))?/g) ?? []).length
  const elements = (bare.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length
  return [ids, classes + pseudos, elements]
}

function assertCap(css: string) {
  const rules = css.split('\n').filter((line) => line.includes('{') && !line.trim().startsWith('@'))
  expect(rules.length).toBeGreaterThan(0)
  for (const line of rules) {
    const selectors = line.slice(0, line.indexOf('{')).split(',')
    for (const selector of selectors) {
      const [a, b, c] = specificity(selector.trim())
      expect(a, selector).toBe(0)
      expect(b, selector).toBeLessThanOrEqual(1)
      expect(c, selector).toBeLessThanOrEqual(1)
    }
  }
}

describe('questions and answers layouts', () => {
  it('keeps accordion as the default and rejects an unknown layout', () => {
    const closed = registry.validate({ id: 'b_test1', type: 'FAQ', v: 1, props: { items } })
    expect(closed.ok).toBe(true)
    if (closed.ok) expect(closed.props.layout).toBe('accordion')
    expect(registry.validate({ id: 'b_test1', type: 'FAQ', v: 1, props: { layout: 'accordion', items } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'FAQ', v: 1, props: { layout: 'columns', items } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'FAQ', v: 1, props: { layout: 'grid', items } }).ok).toBe(false)

    const fields = fieldsForBlock('FAQ')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'layout', 'items', 'background'])
    expect(fields.find((field) => field.name === 'layout')).toMatchObject({ label: 'Layout', kind: 'enum', options: ['accordion', 'columns'] })
    expect(visibleFieldsForBlock('FAQ', {}).find((field) => field.name === 'layout')?.options).toEqual(['accordion', 'columns'])
    expect(FAQ.ai?.fields).toContain('accordion')
    expect(FAQ.ai?.fields).toContain('columns')
    expect(FAQ.ai?.avoidWhen).toContain('same layout')
  })

  it('renders omitted props the same as accordion, with no new sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: faqDoc(FAQ.sample as Record<string, unknown>), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: faqDoc({ ...(FAQ.sample as Record<string, unknown>), layout: 'accordion' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    const style = styleOf(omitted.html)
    expect(style).not.toContain(FAQ_COLUMNS_CSS.trim())
    expect(style).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(omitted.html).toContain('<div class="faq">')
    expect(omitted.html).toContain('<details>')
    expect(omitted.html).toContain('<summary>Is my gift tax deductible?</summary>')
    expect(omitted.html).not.toContain('faq-columns')
    expect(omitted.html).not.toContain('<dl')
    expect(omitted.html).not.toContain('FAQPage')
    expect(omitted.html).not.toMatch(/<script src=/)
  })

  it('leaves the default all-blocks golden byte-identical', async () => {
    const stock = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!
    const rendered = await renderPageHtml({ ...SECTION_RENDER, doc: stock.doc, site: stock.site, now: SECTION_NOW })
    const expected = readFileSync(join(fixtureDir, 'all-blocks-default.html'), 'utf8')
    expect(rendered.html).toBe(expected)
    expect(expected).toContain('<div class="faq">')
    expect(expected).not.toContain('faq-columns')
  })

  it('draws every answer in a description list and asks for the shared columns', async () => {
    const columns = await renderPageHtml({ ...SECTION_RENDER, doc: faqDoc({ heading: 'Before you give', layout: 'columns', items, background: 'warm' }), site })
    expect(columns.html).toContain('class="section bg-warm layout-columns"')
    expect(columns.html).toContain('<dl class="faq faq-columns sk-c2">')
    expect(columns.html).toContain('<dt>Is my gift tax deductible?</dt>')
    expect(columns.html).toContain('<dd class="prose"><p><span>Yes, in the US.</span></p></dd>')
    expect(columns.html).toContain('<dt>Can I give monthly?</dt>')
    const list = columns.html.slice(columns.html.indexOf('<dl'), columns.html.indexOf('</dl>'))
    expect(list.indexOf('<dt>')).toBeLessThan(list.indexOf('<dd'))
    expect(list).not.toContain('<details')
    expect(list).not.toContain('<summary')
    const style = styleOf(columns.html)
    expect(style).toContain(FAQ_COLUMNS_CSS.trim())
    expect(style).toContain(SK_PRIMITIVES_CSS.trim())
    expect(style.indexOf(SK_PRIMITIVES_CSS.trim())).toBeLessThan(style.indexOf(FAQ_COLUMNS_CSS.trim()))
    expect(columns.html).not.toContain('FAQPage')
    expect(jsonLd(columns.html)).toBe(jsonLd((await renderPageHtml({ ...SECTION_RENDER, doc: faqDoc({ heading: 'Before you give', items, background: 'warm' }), site })).html))
  })

  it('keeps the sheet inside the specificity cap and does not repeat the column grid', () => {
    expect(FAQ_COLUMNS_CSS).not.toMatch(/:where\([^)]*,/)
    expect(FAQ_COLUMNS_CSS).not.toContain('@keyframes')
    expect(FAQ_COLUMNS_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(FAQ_COLUMNS_CSS).not.toContain('.sk-c2')
    expect(FAQ_COLUMNS_CSS).not.toContain('grid-template-columns')
    assertCap(FAQ_COLUMNS_CSS)
    expect(FAQ_COLUMNS_CSS).toContain('.faq-columns{margin:0;max-width:none;gap:1.75rem clamp(1.5rem,4vw,3.5rem)}')
    expect(FAQ_COLUMNS_CSS).toContain(':where(.faq-columns) dd{margin:0}')
  })

  it('lets site CSS follow the columns sheet, after the theme layer, and leaves glass on the accordion', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), theme: 'showcase' as const, customCss: '.faq{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const rendered = await renderPageHtml({
      ...SECTION_RENDER,
      doc: faqDoc({ heading: 'Before you give', layout: 'columns', items }),
      site: branded,
    })
    const style = styleOf(rendered.html)
    const sheet = style.indexOf(FAQ_COLUMNS_CSS.trim())
    const theme = style.indexOf('.faq{max-width:52rem')
    expect(theme).toBeGreaterThan(-1)
    expect(sheet).toBeGreaterThan(theme)
    expect(style.indexOf('.faq{color:var(--ink)}')).toBeGreaterThan(sheet)
    const list = rendered.html.slice(rendered.html.indexOf('<dl'), rendered.html.indexOf('</dl>'))
    expect(list).not.toContain('data-glass')

    const accordion = await renderPageHtml({
      ...SECTION_RENDER,
      doc: faqDoc({ heading: 'Before you give', items }),
      site: branded,
    })
    expect(accordion.html).toContain('<details data-glass="card">')
    const plain = await renderPageHtml({
      ...SECTION_RENDER,
      doc: faqDoc({ heading: 'Before you give', layout: 'columns', items }),
      site: { ...site, brand: branded.brand },
    })
    const slice = (html: string) => html.slice(html.indexOf('<dl'), html.indexOf('</dl>'))
    expect(slice(rendered.html)).toBe(slice(plain.html))
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'FAQ', props: { heading: 'Before you give', items } },
    }])
    expect(added.doc.blocks[0]!.props.layout).toBe('accordion')
    const id = added.doc.blocks[0]!.id
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'columns' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('columns')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('accordion')
  })
})

describe('questions and answers layouts for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['FAQ'] })
    expect(listed.components[0].fields_guidance).toContain('layout is accordion')
    expect(listed.components[0].use_when).toContain('columns when every answer')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'FAQ',
      props: { heading: 'Before you give', items },
      reason: 'The owner asked for the real questions.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'FAQ').block_id

    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'grid' },
      reason: 'Try a layout that does not exist.',
    }, publisher.agent))).toBe('validation_failed')

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'columns' },
      reason: 'The owner asked for the answers to stay open.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'FAQ')
    expect(draft.props.layout).toBe('columns')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'FAQ')
    expect(restored.props.layout).toBe('accordion')
  })
})
