import { describe, expect, it } from 'vitest'
import { fieldsForBlock, visibleFieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { Stats } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { emptyPageDoc } from '../shared/page'
import { SK_PRIMITIVES_CSS, STATS_LAYOUT_CSS } from '../shared/theme-css'
import { SECTION_CASES, SECTION_RENDER, STATS_LAYOUT_CASES } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

const items = [
  { value: '1,000+', label: 'animals treated each month' },
  { value: '48', label: 'volunteers on the rota' },
]

function statsDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_stats', type: 'Stats', v: 1, props }]
  return doc
}

function styleOf(html: string): string {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (style === undefined) throw new Error('missing style tag')
  return style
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

describe('numbers layouts', () => {
  it('keeps boxes as the default and rejects an unknown layout', () => {
    const boxed = registry.validate({ id: 'b_test1', type: 'Stats', v: 1, props: { items } })
    expect(boxed.ok).toBe(true)
    if (boxed.ok) expect(boxed.props.layout).toBe('boxes')
    expect(registry.validate({ id: 'b_test1', type: 'Stats', v: 1, props: { layout: 'plain', items } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'Stats', v: 1, props: { layout: 'band', items } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'Stats', v: 1, props: { layout: 'banner', items } }).ok).toBe(false)

    const fields = fieldsForBlock('Stats')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'layout', 'items', 'background'])
    expect(visibleFieldsForBlock('Stats', {}).find((field) => field.name === 'layout')?.options).toEqual(['boxes', 'plain', 'band'])
    expect(Stats.ai?.fields).toContain('plain')
    expect(Stats.ai?.fields).toContain('band')
    expect(Stats.ai?.avoidWhen).toContain('same layout')
  })

  it('renders omitted props the same as boxes, with no new sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: statsDoc(Stats.sample as Record<string, unknown>), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: statsDoc({ ...(Stats.sample as Record<string, unknown>), layout: 'boxes' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    const style = styleOf(omitted.html)
    expect(style).not.toContain(STATS_LAYOUT_CSS.trim())
    expect(style).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(omitted.html).toContain('<div class="stats">')
    expect(omitted.html).not.toContain('stats-open')
    expect(omitted.html).not.toContain('stats-plain')
    expect(omitted.html).not.toContain('stats-band')
    expect(omitted.html).not.toContain('stats-rule')
    expect(omitted.html).not.toMatch(/<script src=/)
  })

  it('draws plain and band, and keeps the value before the label', async () => {
    const plain = await renderPageHtml({ ...SECTION_RENDER, doc: statsDoc({ heading: 'This year', layout: 'plain', items, background: 'warm' }), site })
    expect(plain.html).toContain('class="section bg-warm stats-open stats-plain"')
    expect(plain.html).toContain('<div class="stats">')
    expect(plain.html).toContain('<div class="stats-rule">')
    expect(plain.html).not.toContain('class="sk-')
    expect(styleOf(plain.html)).toContain(STATS_LAYOUT_CSS.trim())
    expect(styleOf(plain.html)).not.toContain(SK_PRIMITIVES_CSS.trim())

    const band = await renderPageHtml({ ...SECTION_RENDER, doc: statsDoc({ heading: 'Tonight', layout: 'band', items }), site })
    expect(band.html).toContain('class="section stats-open stats-band"')
    expect(band.html).toContain('<div class="stats-rule">')
    const cell = band.html.slice(band.html.indexOf('<div class="stats">'), band.html.indexOf('</section>'))
    expect(cell.indexOf('stat-value')).toBeLessThan(cell.indexOf('stat-label'))
    expect(cell.indexOf('>1,000+<')).toBeLessThan(cell.indexOf('>animals treated each month<'))
    expect(styleOf(band.html)).toContain(STATS_LAYOUT_CSS.trim())

    const one = await renderPageHtml({ ...SECTION_RENDER, doc: statsDoc({ layout: 'plain', items: [items[0]!] }), site })
    expect(one.html).toContain('class="section stats-open stats-plain"')
    expect(one.html).not.toContain('class="stats-rule"')
  })

  it('keeps the sheet inside the specificity cap, with accent ink on the band', () => {
    expect(STATS_LAYOUT_CSS).not.toMatch(/:where\([^)]*,/)
    expect(STATS_LAYOUT_CSS).not.toContain('@keyframes')
    expect(STATS_LAYOUT_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(STATS_LAYOUT_CSS).not.toMatch(/(^|[{;])order:/)
    assertCap(STATS_LAYOUT_CSS)
    expect(STATS_LAYOUT_CSS).toContain('.stats-open{text-align:center;--stats-rule:var(--line)}')
    expect(STATS_LAYOUT_CSS).toContain('.stats-band{background:var(--accent);color:var(--accent-ink);--stats-rule:color-mix(in srgb, var(--accent-ink) 40%, transparent)}')
    expect(STATS_LAYOUT_CSS).toContain(':where(.stats-band) .stat-value,:where(.stats-band) .stat-label{color:inherit}')
    expect(STATS_LAYOUT_CSS).toContain(':where(.stats-open)')
    expect(STATS_LAYOUT_CSS).not.toContain('.stats-plain')
    expect(STATS_LAYOUT_CSS.match(/color-mix\(/g)).toHaveLength(1)
    expect(STATS_LAYOUT_CSS.match(/@media/g)).toHaveLength(1)
  })

  it('lets site CSS follow the numbers sheet, after the theme layer', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), theme: 'showcase' as const, customCss: '.stats{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const rendered = await renderPageHtml({
      ...SECTION_RENDER,
      doc: statsDoc({ heading: 'Tonight', layout: 'band', items }),
      site: branded,
    })
    const style = styleOf(rendered.html)
    const sheet = style.indexOf(STATS_LAYOUT_CSS.trim())
    const theme = style.indexOf('body{font-size:18px;line-height:1.65}')
    expect(theme).toBeGreaterThan(-1)
    expect(sheet).toBeGreaterThan(theme)
    expect(style.indexOf('.stats{color:var(--ink)}')).toBeGreaterThan(sheet)
    expect(rendered.html).toContain('<div class="stats" data-glass="card">')
  })

  it('uses the same markup shape on the default theme and the showcase theme', async () => {
    const props = { heading: 'This year', layout: 'plain' as const, items }
    const def = await renderPageHtml({ ...SECTION_RENDER, doc: statsDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'default' } } })
    const show = await renderPageHtml({ ...SECTION_RENDER, doc: statsDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'showcase' } } })
    const slice = (html: string) => html.slice(html.indexOf('<section class="section stats-open stats-plain"'), html.indexOf('</section>'))
    expect(slice(show.html)).toBe(slice(def.html))
  })

  it('matches a golden for every layout', () => {
    expect(STATS_LAYOUT_CASES.map((entry) => entry.name)).toEqual(['stats-boxes', 'stats-plain', 'stats-band'])
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'Stats', props: { heading: 'This year', items } },
    }])
    expect(added.doc.blocks[0]!.props.layout).toBe('boxes')
    const id = added.doc.blocks[0]!.id
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'band' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('band')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('boxes')
  })
})

describe('numbers layouts for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['Stats'] })
    expect(listed.components[0].fields_guidance).toContain('layout is boxes')
    expect(listed.components[0].use_when).toContain('band for numbers')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'Stats',
      props: { heading: 'This year', items },
      reason: 'The owner asked for the real figures.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Stats').block_id

    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'banner' },
      reason: 'Try a layout that does not exist.',
    }, publisher.agent))).toBe('validation_failed')

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'plain' },
      reason: 'The owner asked for numbers without boxes.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Stats')
    expect(draft.props.layout).toBe('plain')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Stats')
    expect(restored.props.layout).toBe('boxes')
  })
})
