import { describe, expect, it } from 'vitest'
import { fieldsForBlock, visibleFieldsForBlock, visibleListItemFields } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { IMG, setup } from './helpers'
import { CardGrid, SAMPLE_MEDIA_ID } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { emptyPageDoc } from '../shared/page'
import { CARD_LAYOUT_CSS, SK_PRIMITIVES_CSS } from '../shared/theme-css'
import { CARD_LAYOUT_CASES, SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

const photo = { media: SAMPLE_MEDIA_ID, alt: 'A rescued puppy wrapped in a blanket' }
const baseCards = [
  { title: 'Adopt', text: 'Give a rescued animal a home.', image: photo, link: { label: 'See how', href: '/adopt' } },
  { title: 'Volunteer', text: 'Spend time with animals in our care.' },
]

function cardDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_cardgrid', type: 'CardGrid', v: 1, props }]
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

describe('card layouts', () => {
  it('requires a photo on every overlay card, and keeps cards as the default', () => {
    const boxed = registry.validate({ id: 'b_test1', type: 'CardGrid', v: 1, props: { cards: [{ title: 'Adopt' }] } })
    expect(boxed.ok).toBe(true)
    if (boxed.ok) expect(boxed.props.layout).toBe('cards')

    const overlay = registry.validate({
      id: 'b_test1',
      type: 'CardGrid',
      v: 1,
      props: { layout: 'overlay', cards: [{ title: 'Kennels', image: IMG }, { title: 'Yard', image: IMG }] },
    })
    expect(overlay.ok).toBe(true)

    const missing = registry.validate({
      id: 'b_test1',
      type: 'CardGrid',
      v: 1,
      props: { layout: 'overlay', cards: [{ title: 'Kennels', image: IMG }, { title: 'Yard' }] },
    }, 'blocks.0.props')
    expect(missing.ok).toBe(false)
    if (!missing.ok) {
      expect(missing.issues.find((issue) => issue.path.endsWith('.cards.1.image'))?.message).toBe('Add a photo on every card for the overlay layout.')
    }

    expect(registry.validate({ id: 'b_test1', type: 'CardGrid', v: 1, props: { layout: 'banner', cards: [{ title: 'Adopt' }] } }).ok).toBe(false)
    expect(registry.validate({ id: 'b_test1', type: 'CardGrid', v: 1, props: { columns: '5', cards: [{ title: 'Adopt' }] } }).ok).toBe(false)
    expect(registry.validate({ id: 'b_test1', type: 'CardGrid', v: 1, props: { cards: [{ title: 'Adopt', label: 'x'.repeat(41) }] } }).ok).toBe(false)
    const labelled = registry.validate({ id: 'b_test1', type: 'CardGrid', v: 1, props: { cards: [{ title: 'Adopt', label: '12 March' }] } })
    expect(labelled.ok).toBe(true)

    const fields = fieldsForBlock('CardGrid')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'layout', 'columns', 'cards', 'background'])
    const cards = fields.find((field) => field.name === 'cards')
    expect(cards?.item?.map((field) => field.name)).toEqual(['title', 'label', 'text', 'image', 'link'])
    expect(cards?.item?.find((field) => field.name === 'label')?.max).toBe(40)
    expect(visibleFieldsForBlock('CardGrid', {}).find((field) => field.name === 'layout')?.options).toEqual(['cards', 'plain', 'overlay', 'rows'])
    expect(visibleListItemFields('CardGrid', cards!, { layout: 'overlay' }).find((field) => field.name === 'image')?.optional).toBe(false)
    expect(visibleListItemFields('CardGrid', cards!, {}).find((field) => field.name === 'image')?.optional).toBe(true)
    expect(CardGrid.ai?.fields).toContain('overlay')
    expect(CardGrid.ai?.fields).toContain('rows')
    expect(CardGrid.ai?.avoidWhen).toContain('same layout')
  })

  it('renders omitted props the same as cards and three columns, with no new sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc(CardGrid.sample as Record<string, unknown>), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: cardDoc({ ...(CardGrid.sample as Record<string, unknown>), layout: 'cards', columns: '3' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    const style = styleOf(omitted.html)
    expect(style).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(style).not.toContain(CARD_LAYOUT_CSS.trim())
    expect(omitted.html).toContain('<div class="cards">')
    expect(omitted.html).toContain('<article class="card">')
    expect(omitted.html).not.toContain('cards-plain')
    expect(omitted.html).not.toContain('card-label')
    expect(omitted.html).not.toMatch(/<script src=/)
  })

  it('draws each layout and column count, and ignores columns on rows', async () => {
    const grid = '(min-width: 1160px) 364px, (min-width: 1024px) 33vw, (min-width: 700px) 50vw, 100vw'
    const half = '(min-width: 1160px) 560px, (min-width: 700px) 50vw, 100vw'
    const four = '(min-width: 1160px) 270px, (min-width: 1024px) 25vw, (min-width: 700px) 50vw, 100vw'
    const row = '(min-width: 700px) 192px, 100vw'

    const plain = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc({ layout: 'plain', cards: baseCards }), site })
    expect(plain.html).toContain('class="cards cards-plain"')
    expect(plain.html).toContain('class="card sk-flat"')
    expect(plain.html).toContain('<a class="btn" href="/adopt">See how</a>')
    expect(plain.html).not.toContain('<a class="btn-link"')
    expect(styleOf(plain.html)).toContain(SK_PRIMITIVES_CSS.trim())
    expect(styleOf(plain.html)).toContain(CARD_LAYOUT_CSS.trim())
    expect(plain.html).toContain(`sizes="${grid}"`)

    const two = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc({ columns: '2', cards: baseCards }), site })
    expect(two.html).toContain('class="cards sk-c2"')
    expect(two.html).not.toContain('cards-plain')
    expect(styleOf(two.html)).toContain(SK_PRIMITIVES_CSS.trim())
    expect(styleOf(two.html)).not.toContain('.card-label')
    expect(two.html).toContain(`sizes="${half}"`)

    const fourCol = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc({ layout: 'overlay', columns: '4', cards: baseCards.map((card) => ({ ...card, image: photo })) }), site })
    expect(fourCol.html).toContain('class="cards cards-overlay sk-c4"')
    expect(fourCol.html).toContain('class="btn-link"')
    expect(fourCol.html).toContain(`sizes="${four}"`)

    const rows = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc({ layout: 'rows', columns: '4', cards: baseCards }), site })
    expect(rows.html).toContain('class="cards cards-rows sk-list"')
    expect(rows.html).not.toMatch(/class="[^"]*\bsk-c4\b/)
    expect(rows.html).toContain('class="card sk-bare sk-rules cards-row-photo"')
    expect(rows.html).toContain('class="card sk-bare sk-rules"')
    expect(rows.html).toContain('class="sk-r43"')
    expect(rows.html).toContain('class="btn-link"')
    expect(rows.html).toContain(`sizes="${row}"`)

    const labelled = await renderPageHtml({
      ...SECTION_RENDER,
      doc: cardDoc({ cards: [{ title: 'Fair', text: 'In the yard.', label: '12 March <script>' }] }),
      site,
    })
    expect(labelled.html).toContain('class="eyebrow card-label"')
    expect(labelled.html).toContain('12 March &lt;script&gt;')
    expect(styleOf(labelled.html)).toContain(CARD_LAYOUT_CSS.trim())
    expect(styleOf(labelled.html)).not.toContain(SK_PRIMITIVES_CSS.trim())

    const blank = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc({ cards: [{ title: 'Fair', label: '   ' }] }), site })
    expect(blank.html).not.toContain('card-label')
    expect(styleOf(blank.html)).not.toContain(CARD_LAYOUT_CSS.trim())

    const overlayBare = await renderPageHtml({
      ...SECTION_RENDER,
      doc: cardDoc({ layout: 'overlay', cards: [{ title: 'Kennels', text: 'Warm beds.', image: photo }] }),
      site,
    })
    expect(overlayBare.html).toContain('class="cards cards-overlay"')
    expect(overlayBare.html).not.toContain('<a class="btn-link"')
    expect(styleOf(overlayBare.html)).toContain(CARD_LAYOUT_CSS.trim())
    expect(styleOf(overlayBare.html)).not.toContain(SK_PRIMITIVES_CSS.trim())
  })

  it('keeps overlay text on an ink scrim and inside the specificity cap', () => {
    expect(SK_PRIMITIVES_CSS).not.toMatch(/:where\([^)]*,/)
    expect(CARD_LAYOUT_CSS).not.toMatch(/:where\([^)]*,/)
    expect(SK_PRIMITIVES_CSS).not.toContain('@keyframes')
    expect(CARD_LAYOUT_CSS).not.toContain('@keyframes')
    expect(SK_PRIMITIVES_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    const hexes = CARD_LAYOUT_CSS.match(/#[0-9a-fA-F]{3,8}/g) ?? []
    expect(hexes.length).toBeGreaterThan(0)
    expect(hexes.every((hex) => hex.toLowerCase() === '#fff')).toBe(true)
    assertCap(SK_PRIMITIVES_CSS)
    assertCap(CARD_LAYOUT_CSS)
    expect(CARD_LAYOUT_CSS).toContain(':where(.cards-plain)')
    expect(CARD_LAYOUT_CSS).toContain(':where(.cards-overlay)')
    expect(CARD_LAYOUT_CSS).toContain(':where(.cards-rows)')

    const scrim = CARD_LAYOUT_CSS.split('\n').find((line) => line.includes(':where(.cards-overlay) .card-body{') && line.includes('linear-gradient'))
    expect(scrim).toBeTruthy()
    expect(scrim).toContain('linear-gradient(to top,')
    const mixes = [...scrim!.matchAll(/var\(--ink\)\s+(\d+)%/g)]
    expect(mixes.length).toBeGreaterThan(0)
    expect(Math.max(...mixes.map((mix) => Number(mix[1])))).toBeGreaterThanOrEqual(75)
    for (const mix of mixes) expect(Number(mix[1])).toBeGreaterThanOrEqual(75)
  })

  it('lets site CSS follow the card sheet, and keeps the glass hook on .card', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), customCss: '.card{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const rendered = await renderPageHtml({
      ...SECTION_RENDER,
      doc: cardDoc({ layout: 'overlay', cards: [{ title: 'Kennels', text: 'Warm beds.', image: photo, link: { label: 'Look', href: '/look' } }] }),
      site: branded,
    })
    const style = styleOf(rendered.html)
    expect(style.indexOf(CARD_LAYOUT_CSS.trim())).toBeGreaterThan(style.indexOf(SK_PRIMITIVES_CSS.trim()))
    expect(style.indexOf('.card{color:var(--ink)}')).toBeGreaterThan(style.indexOf(CARD_LAYOUT_CSS.trim()))
    expect(rendered.html).toContain('<article class="card" data-glass="card">')
    expect(rendered.html).toContain('class="btn-link"')
  })

  it('uses the same card markup on the default theme and the showcase theme', async () => {
    const props = { layout: 'overlay' as const, columns: '2' as const, cards: [{ title: 'Kennels', text: 'Warm beds.', image: photo, label: 'Open' }] }
    const def = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'default' } } })
    const show = await renderPageHtml({ ...SECTION_RENDER, doc: cardDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'showcase' } } })
    const slice = (html: string) => html.slice(html.indexOf('<div class="cards'), html.indexOf('</section>'))
    expect(slice(show.html)).toBe(slice(def.html))
    expect(slice(def.html)).toContain('cards-overlay')
    expect(slice(def.html)).toContain('sk-c2')
    expect(slice(def.html)).toContain('eyebrow card-label')
  })

  it('gives showcase bare cards room inside the hover tile without shifting the text', async () => {
    const rows = await renderPageHtml({
      ...SECTION_RENDER,
      doc: cardDoc({ layout: 'rows', cards: baseCards }),
      site: { ...site, brand: { ...defaultBrandDoc(), theme: 'showcase' } },
    })
    const style = styleOf(rows.html)
    expect(style).toContain('.card.sk-bare{padding-inline:.75rem;margin-inline:-.75rem;transition:transform .3s,box-shadow .3s,background-color .3s}')
    expect(style).toContain('.card.sk-bare:hover{background:var(--surface);border-radius:var(--radius-card)}')
    expect(style).toContain('@media (prefers-reduced-motion:reduce){.card:hover{transform:none}.card:hover img{transform:none}}')
    expect(style).toContain('.card:hover{transform:translateY(-4px);box-shadow:var(--shadow-raised)}')
  })

  it('matches a golden for every layout', async () => {
    expect(CARD_LAYOUT_CASES.map((entry) => entry.name)).toEqual([
      'cards-2', 'cards-3', 'cards-4', 'cards-plain', 'cards-plain-2', 'cards-plain-4',
      'cards-overlay', 'cards-overlay-2', 'cards-overlay-4', 'cards-rows', 'cards-label', 'cards-rows-label',
    ])
    const rows = CARD_LAYOUT_CASES.find((entry) => entry.name === 'cards-rows')!
    const rendered = await renderPageHtml({ ...SECTION_RENDER, doc: rows.doc, site: rows.site })
    expect(rendered.html).not.toMatch(/class="[^"]*\bsk-c4\b/)
    expect(rendered.html).toContain('cards-rows')
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'CardGrid', props: { heading: 'Ways to help', cards: [{ title: 'Adopt', text: 'A home.' }] } },
    }])
    const id = added.doc.blocks[0]!.id
    expect(added.doc.blocks[0]!.props.layout).toBe('cards')
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'plain', columns: '2', cards: [{ title: 'Adopt', text: 'A home.', label: 'Care' }] },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('plain')
    expect(edited.doc.blocks[0]!.props.columns).toBe('2')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('cards')
    expect(undone.doc.blocks[0]!.props.columns).toBeUndefined()
    expect((undone.doc.blocks[0]!.props.cards as { label?: string }[])[0]!.label).toBeUndefined()
  })
})

describe('card layouts for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['CardGrid'] })
    expect(listed.components[0].fields_guidance).toContain('layout is cards')
    expect(listed.components[0].use_when).toContain('plain for services')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'CardGrid',
      props: { heading: 'Ways to help', cards: [{ title: 'Adopt', text: 'A home.' }] },
      reason: 'The owner asked for ways to help.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'CardGrid').block_id

    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'overlay' },
      reason: 'Overlay needs a photo on every card.',
    }, publisher.agent))).toBe('validation_failed')

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'plain', columns: '2' },
      reason: 'The owner asked for services in two columns.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'CardGrid')
    expect(draft.props.layout).toBe('plain')
    expect(draft.props.columns).toBe('2')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'CardGrid')
    expect(restored.props.layout).toBe('cards')
    expect(restored.props.columns).toBeUndefined()
  })
})
