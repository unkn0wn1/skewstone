import { describe, expect, it } from 'vitest'
import { fieldsForBlock, visibleFieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { CORE_BLOCKS, Pricing, STARTER_BLOCKS } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { STARTER_TEMPLATES } from '../server/services/seed-data'
import { emptyPageDoc } from '../shared/page'
import { composePageFromPlan } from '../shared/page-compose'
import { PLACEHOLDER_MARK, pagePlanSchema } from '../shared/page-brief'
import { PRICING_CSS, SK_PRIMITIVES_CSS, THEME_CSS } from '../shared/theme-css'
import { PRICING_CASES, SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

const given = { name: 'Consultation', price: '£120 including VAT', period: 'an hour' }
const booked = { name: 'Retainer', price: '£49 a month', tag: 'Most booked', highlight: true, features: ['One return visit'], cta: { label: 'Book', href: '/contact' } }

function messages(props: Record<string, unknown>): string[] {
  const res = registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props })
  return res.ok ? [] : res.issues.map((issue) => issue.message)
}

function pricingDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_price', type: 'Pricing', v: 1, props }]
  return doc
}

function styleOf(html: string): string {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (style === undefined) throw new Error('missing style tag')
  return style
}

function sectionSlice(html: string): string {
  const start = html.indexOf('<section class="section price"')
  const end = html.indexOf('</section>', start)
  return html.slice(start, end)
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

function plan(type: string, props?: Record<string, unknown>) {
  return pagePlanSchema.parse({
    title: 'Fees',
    template: 'standard',
    purpose: 'Show the prices the person gave',
    audience: 'Visitors',
    usage: 'standard',
    cta: { kind: 'none' },
    tone: 'neutral',
    sections: [{ type, ...(props ? { props } : {}), purpose: 'The prices' }],
    summary: 'A fees page.',
  })
}

describe('pricing', () => {
  it('defaults to plans and rejects a price the schema cannot store', () => {
    expect(STARTER_BLOCKS.map((block) => block.type)).not.toContain('Pricing')
    expect(CORE_BLOCKS.map((block) => block.type)).toContain('Pricing')
    const omitted = registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props: { items: [given] } })
    expect(omitted.ok).toBe(true)
    if (omitted.ok) expect(omitted.props.layout).toBe('plans')
    expect(registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props: { layout: 'list', items: [given, booked] } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props: { layout: 'grid', items: [given] } }).ok).toBe(false)

    const many = Array.from({ length: 24 }, (_, index) => ({ name: `Item ${index + 1}`, price: '£10' }))
    expect(registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props: { layout: 'list', items: many } }).ok).toBe(true)
    expect(messages({ layout: 'list', items: [...many, { name: 'One more', price: '£10' }] })).toContain('Show at most 24 prices.')
    expect(messages({ items: [] })).toContain('Add at least one price.')
    expect(messages({ items: [given, given, given, given, given] })).toEqual(['Show at most 4 plans.'])
    expect(messages({ items: [booked, { ...given, highlight: true, tag: 'Also' }] })).toEqual(['Highlight at most one plan.'])
    expect(registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props: { layout: 'list', items: [booked, { ...given, highlight: true, tag: 'Also' }] } }).ok).toBe(true)
    expect(messages({ items: [{ ...given, highlight: true }] })).toContain('Add a tag for the highlighted price.')
    expect(messages({ layout: 'list', items: [{ ...given, highlight: true }] })).toContain('Add a tag for the highlighted price.')
    expect(messages({ items: [{ ...given, features: Array.from({ length: 9 }, () => 'A feature') }] })).toContain('Show at most 8 features.')
    expect(messages({ items: [{ name: 'Consultation', price: '£120 including VAT plus extra' }] })).toContain('Keep this under 24 characters.')
    expect(registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props: { items: [{ ...given, cta: { label: 'Book', href: 'javascript:alert(1)' } }] } }).ok).toBe(false)
    expect(registry.validate({ id: 'b_price', type: 'Pricing', v: 1, props: Pricing.sample as Record<string, unknown> }).ok).toBe(true)

    const fields = fieldsForBlock('Pricing')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'intro', 'layout', 'items', 'background'])
    const item = fields.find((field) => field.name === 'items')?.item ?? []
    expect(item.map((field) => field.label)).toEqual(['Name', 'Price', 'Period', 'Note', 'Features', 'Button', 'Highlighted', 'Tag'])
    expect(item.find((field) => field.name === 'features')?.item?.[0]?.label).toBe('Feature')
    expect(visibleFieldsForBlock('Pricing', {}).find((field) => field.name === 'layout')?.options).toEqual(['plans', 'list'])
    expect(Pricing.ai?.fields).toContain('plans')
    expect(Pricing.ai?.fields).toContain('list')
    expect(Pricing.ai?.fields).toContain('VAT')
    expect(Pricing.ai?.avoidWhen).toContain('same layout')
  })

  it('renders the price text as given, and emits the sheet only on a pricing page', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: pricingDoc(Pricing.sample as Record<string, unknown>), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: pricingDoc({ ...(Pricing.sample as Record<string, unknown>), layout: 'plans' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    expect(omitted.html).toContain('£120 including VAT')
    expect(omitted.html).toContain('£49 a month')
    expect(omitted.html).not.toContain('£120.00')
    expect(omitted.html).not.toContain('£49.00')
    expect(omitted.html).toContain('<div class="tiers price-plans" role="list" aria-labelledby="b_price-heading">')
    expect(omitted.html).toContain('<h3>Consultation</h3>')
    expect(omitted.html).toContain('<article class="tier price-mark" role="listitem">')
    expect(omitted.html).toContain('<div class="tiers price-features sk-list" role="list">')
    expect(omitted.html).toContain('class="price-period"')
    expect(omitted.html).not.toContain('price-plans sk-list')
    expect(sectionSlice(omitted.html)).not.toContain('tier-frequency')
    expect(sectionSlice(omitted.html)).not.toContain('price-four')
    expect(styleOf(omitted.html)).toContain(PRICING_CSS.trim())
    expect(styleOf(omitted.html)).toContain(SK_PRIMITIVES_CSS.trim())
    expect(omitted.html).not.toMatch(/<script src=/)

    const four = [given, { name: 'Retainer', price: '£49 a month' }, { name: 'Letter', price: '£40 including VAT' }, { name: 'Visit', price: '£75 including VAT' }]
    const wide = await renderPageHtml({ ...SECTION_RENDER, doc: pricingDoc({ heading: 'Fees', layout: 'plans', items: four, background: 'warm' }), site })
    expect(wide.html).toContain('class="section bg-warm price"')
    expect(wide.html).toContain('<div class="tiers price-plans price-four"')
    expect(styleOf(wide.html)).not.toContain(SK_PRIMITIVES_CSS.trim())

    const list = await renderPageHtml({ ...SECTION_RENDER, doc: pricingDoc({ heading: 'Fees', layout: 'list', items: [given, booked] }), site })
    expect(list.html).toContain('<div class="tiers price-list sk-list"')
    expect(list.html).toContain('<div class="price-row" role="listitem">')
    expect(list.html).toContain('<div class="price-row price-mark" role="listitem">')
    expect(list.html).not.toContain('price-list sk-list price-four')
    expect(styleOf(list.html)).toContain(PRICING_CSS.trim())
    expect(styleOf(list.html)).toContain(SK_PRIMITIVES_CSS.trim())
    const rowStart = list.html.indexOf('<div class="price-row" role="listitem">')
    const row = list.html.slice(rowStart, list.html.indexOf('<div class="price-row price-mark"'))
    expect(row).not.toContain('...')
    expect(row.indexOf('>Consultation<')).toBeLessThan(row.indexOf('>£120 including VAT<'))

    const other = await renderPageHtml({ ...SECTION_RENDER, doc: emptyPageDoc('Sections'), site })
    expect(styleOf(other.html)).not.toContain(PRICING_CSS.trim())
  })

  it('reuses the tiers grid and keeps the sheet inside the specificity cap', () => {
    expect(THEME_CSS).toContain('.cards, .tiers { display:grid;')
    expect(THEME_CSS).toContain('.card, .tier, .donate-box, .stats > div { background:var(--surface);')
    expect(PRICING_CSS).not.toContain('display:grid')
    expect(PRICING_CSS).not.toContain('list-style')
    expect(PRICING_CSS).not.toContain('clamp(')
    expect(PRICING_CSS).not.toContain('background:var(--surface)')
    expect(PRICING_CSS).not.toContain('padding:1rem')
    expect(PRICING_CSS).not.toMatch(/:where\([^)]*,/)
    expect(PRICING_CSS).not.toContain('@keyframes')
    expect(PRICING_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    assertCap(PRICING_CSS)
    expect(PRICING_CSS.match(/--price-mark:var\(--accent\)/g)).toHaveLength(1)
    expect(PRICING_CSS.match(/font-size:var\(--fs-h3\)/g)).toHaveLength(1)
    expect(PRICING_CSS).toContain(':where(.price) h3{margin:0;font-size:var(--fs-h3)}')
    expect(PRICING_CSS).toContain(':where(.price-list) h3::after{content:"";flex:1;border-bottom:1px dotted var(--price-mark)}')
    expect(PRICING_CSS).toContain(':where(.price-plans) .price-mark{box-shadow:inset 0 0 0 2px var(--price-mark),var(--shadow-card)}')
    expect(SK_PRIMITIVES_CSS).toContain('.sk-list{grid-template-columns:1fr;gap:0}')
  })

  it('lets site CSS follow the pricing sheet, after the theme layer', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), theme: 'showcase' as const, customCss: '.price{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const rendered = await renderPageHtml({
      ...SECTION_RENDER,
      doc: pricingDoc({ heading: 'Fees', layout: 'plans', items: [given, booked] }),
      site: branded,
    })
    const style = styleOf(rendered.html)
    const sheet = style.indexOf(PRICING_CSS.trim())
    const theme = style.indexOf('body{font-size:18px;line-height:1.65}')
    expect(theme).toBeGreaterThan(-1)
    expect(sheet).toBeGreaterThan(theme)
    expect(style.indexOf('.price{color:var(--ink)}')).toBeGreaterThan(sheet)
    expect(rendered.html).toContain('<article class="tier price-mark" role="listitem" data-glass="card">')
    expect(rendered.html).not.toMatch(/<a class="btn"[^>]*data-glass/)
    expect(style).toContain('.tier:where([data-glass-ready])')

    const listed = await renderPageHtml({
      ...SECTION_RENDER,
      doc: pricingDoc({ heading: 'Fees', layout: 'list', items: [given] }),
      site: branded,
    })
    expect(listed.html).not.toMatch(/<div class="price-row[^"]*"[^>]*data-glass/)
  })

  it('uses the same markup on the default theme and the showcase theme', async () => {
    const props = { heading: 'Fees', layout: 'list' as const, items: [given, booked] }
    const def = await renderPageHtml({ ...SECTION_RENDER, doc: pricingDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'default' } } })
    const show = await renderPageHtml({ ...SECTION_RENDER, doc: pricingDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'showcase' } } })
    expect(sectionSlice(show.html)).toBe(sectionSlice(def.html))
  })

  it('matches a golden for each layout, and stays off the all-blocks page', () => {
    expect(PRICING_CASES.map((entry) => entry.name)).toEqual(['pricing-plans', 'pricing-list'])
    const all = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!
    expect(all.doc.blocks.map((block) => block.type)).not.toContain('Pricing')
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'Pricing', props: { heading: 'Fees', items: [given, booked] } },
    }])
    expect(added.doc.blocks[0]!.props.layout).toBe('plans')
    const id = added.doc.blocks[0]!.id
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'list' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('list')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('plans')
  })

  it('keeps a price the person gave, and does not invent one', () => {
    const kept = composePageFromPlan(plan('fees', { heading: 'Fees', items: [{ name: 'Consultation', price: '£120 including VAT' }] }))
    const block = kept.blocks.find((entry) => entry.type === 'Pricing')
    expect(block?.props.items).toEqual([{ name: 'Consultation', price: '£120 including VAT' }])
    expect(JSON.stringify(block?.props)).not.toContain('TBC')

    const repaired = composePageFromPlan(plan('price list'))
    const blank = repaired.blocks.find((entry) => entry.type === 'Pricing')
    expect(JSON.stringify(blank?.props)).toContain('TBC')
    expect(JSON.stringify(blank?.props)).toContain(PLACEHOLDER_MARK)
    expect(JSON.stringify(blank?.props)).not.toMatch(/£|\$|€/)

    const story = composePageFromPlan({ ...plan('Pricing'), template: 'story', usage: 'story' })
    expect(story.blocks.map((entry) => entry.type)).not.toContain('Pricing')
  })

  it('is allowed on the starter page types except Story', () => {
    for (const key of ['home', 'standard', 'campaign'] as const) {
      expect(STARTER_TEMPLATES[key]?.allowedBlocks).toContain('Pricing')
    }
    expect(STARTER_TEMPLATES.story?.allowedBlocks).not.toContain('Pricing')
  })
})

describe('pricing for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['Pricing'] })
    expect(listed.components[0].fields_guidance).toContain('including VAT')
    expect(listed.components[0].fields_guidance).toContain('Highlight at most one plan')
    expect(listed.components[0].use_when).toContain('Copy each price exactly')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'Pricing',
      props: { heading: 'Fees', items: [given, booked] },
      reason: 'The owner gave these two prices.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Pricing').block_id

    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'grid' },
      reason: 'Try a layout that does not exist.',
    }, publisher.agent))).toBe('validation_failed')

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'list' },
      reason: 'The owner asked for a price list.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Pricing')
    expect(draft.props.layout).toBe('list')
    expect(draft.props.items[0].price).toBe('£120 including VAT')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Pricing')
    expect(restored.props.layout).toBe('plans')
  })
})
