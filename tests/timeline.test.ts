import { describe, expect, it } from 'vitest'
import { fieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { Timeline } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { STARTER_TEMPLATES } from '../server/services/seed-data'
import { emptyPageDoc } from '../shared/page'
import { composePageFromPlan } from '../shared/page-compose'
import { PLACEHOLDER_MARK, pagePlanSchema } from '../shared/page-brief'
import { SK_PRIMITIVES_CSS, TIMELINE_CSS } from '../shared/theme-css'
import { SECTION_CASES, SECTION_RENDER, TIMELINE_LAYOUT_CASES } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

const steps = [
  { title: 'Get in touch', text: 'Tell us what you need.' },
  { title: 'We reply', text: 'You hear back with the next step.' },
]

function timelineDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_timeline', type: 'Timeline', v: 1, props }]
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

describe('timeline', () => {
  it('defaults to steps, caps the list, and checks a link like any other', () => {
    const omitted = registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { items: steps } })
    expect(omitted.ok).toBe(true)
    if (omitted.ok) expect(omitted.props.layout).toBe('steps')
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: Timeline.sample as Record<string, unknown> }).ok).toBe(true)
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { layout: 'banner', items: steps } }).ok).toBe(false)
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { items: [steps[0]!] } }).ok).toBe(false)

    const twelve = Array.from({ length: 12 }, (_, index) => ({ title: `Step ${index + 1}` }))
    const thirteen = [...twelve, { title: 'Step 13' }]
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { layout: 'steps', items: twelve } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { layout: 'milestones', items: thirteen } }).ok).toBe(false)
    const over = registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { layout: 'steps', items: thirteen } })
    expect(over.ok).toBe(false)
    if (!over.ok) expect(over.issues.some((issue) => issue.message === 'Show at most 12 items. Agenda can show 24.')).toBe(true)

    const programme = Array.from({ length: 24 }, (_, index) => ({ title: `Item ${index + 1}` }))
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { layout: 'agenda', items: programme } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { layout: 'agenda', items: [...programme, { title: 'One more' }] } }).ok).toBe(false)

    const link = { label: 'Write to us', href: '/contact' }
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { items: [{ ...steps[0], link }, steps[1]] } }).ok).toBe(true)
    const badHref = registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { items: [{ ...steps[0], link: { label: 'Go', href: 'javascript:alert(1)' } }, steps[1]] } })
    expect(badHref.ok).toBe(false)
    if (!badHref.ok) expect(badHref.issues.some((issue) => /https:\/\//.test(issue.message))).toBe(true)
    const noLabel = registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: { items: [{ ...steps[0], link: { href: '/contact' } }, steps[1]] } })
    expect(noLabel.ok).toBe(false)

    const fields = fieldsForBlock('Timeline')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'layout', 'items', 'background'])
    expect(fields.find((field) => field.name === 'layout')?.options).toEqual(['steps', 'milestones', 'agenda'])
    const item = Object.fromEntries((fields.find((field) => field.name === 'items')?.item ?? []).map((field) => [field.name, field]))
    expect(item.when).toMatchObject({ kind: 'text', label: 'Date or time', optional: true, max: 40 })
    expect(item.title).toMatchObject({ kind: 'text', label: 'Title', optional: false, max: 80 })
    expect(item.text).toMatchObject({ kind: 'textarea', max: 280, optional: true })
    expect(item.link).toMatchObject({ kind: 'link', optional: true })
    expect(Timeline.ai?.fields).toContain('Leave when out')
    expect(Timeline.ai?.avoidWhen).toMatch(/Never invent/)
    expect(Timeline.ai?.avoidWhen).toContain('same layout')
    for (const key of ['home', 'standard', 'campaign'] as const) expect(STARTER_TEMPLATES[key]?.allowedBlocks).toContain('Timeline')
    expect(STARTER_TEMPLATES.story?.allowedBlocks).not.toContain('Timeline')
  })

  it('renders steps as an ordered list, with the number in the page and not in a counter', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: timelineDoc(Timeline.sample as Record<string, unknown>), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: timelineDoc({ ...(Timeline.sample as Record<string, unknown>), layout: 'steps' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    const html = omitted.html
    expect(html).toContain('class="section timeline-line timeline-steps"')
    expect(html).toContain('<ol class="timeline"')
    expect(html).toContain('<span class="timeline-mark" aria-hidden="true">1</span>')
    expect(html).toContain('<span class="timeline-mark" aria-hidden="true">2</span>')
    expect(html).toContain('<h3>Get in touch</h3>')
    const section = html.slice(html.indexOf('<section'), html.indexOf('</section>'))
    expect(section).not.toContain('timeline-milestones')
    expect(section).not.toContain('timeline-agenda')
    expect(html).not.toContain('sk-list')
    expect(html).not.toContain('class="sk-')
    expect(styleOf(html)).toContain(TIMELINE_CSS.trim())
    expect(styleOf(html)).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(html).not.toMatch(/<script src=/)
    expect(html).not.toContain('data-glass')
  })

  it('draws a milestones line and agenda rows, and pulls primitives only when they are used', async () => {
    const miles = await renderPageHtml({
      ...SECTION_RENDER,
      doc: timelineDoc({
        heading: 'A short history',
        layout: 'milestones',
        items: [
          { when: '2014', title: 'The shelter opened', text: 'Twelve kennels.' },
          { title: 'Today', text: 'The work continues.' },
        ],
      }),
      site,
    })
    expect(miles.html).toContain('class="section timeline-line timeline-milestones"')
    expect(miles.html).toContain('<p class="eyebrow">2014</p>')
    expect(miles.html).toContain('<span class="timeline-mark" aria-hidden="true"></span>')
    expect(miles.html).not.toMatch(/timeline-mark" aria-hidden="true">\d/)
    expect(styleOf(miles.html)).toContain(TIMELINE_CSS.trim())
    expect(styleOf(miles.html)).not.toContain(SK_PRIMITIVES_CSS.trim())

    const agenda = await renderPageHtml({
      ...SECTION_RENDER,
      doc: timelineDoc({
        heading: 'The day',
        layout: 'agenda',
        background: 'warm',
        items: [
          { when: '09:30', title: 'Doors', text: 'The hall opens.', link: { label: 'Tickets', href: '/tickets' } },
          { when: '11:30', title: 'Close' },
        ],
      }),
      site,
    })
    expect(agenda.html).toContain('class="section bg-warm timeline-agenda"')
    expect(agenda.html).toContain('<ol class="timeline sk-list"')
    expect(agenda.html).toContain('<li class="sk-rules"><div class="sk-head"><h3>Doors</h3><p class="eyebrow">09:30</p></div><p>The hall opens.</p><a class="btn-link" href="/tickets">Tickets</a></li>')
    expect(agenda.html).toContain('<a class="btn-link" href="/tickets">Tickets</a>')
    const agendaSection = agenda.html.slice(agenda.html.indexOf('<section'), agenda.html.indexOf('</section>'))
    expect(agendaSection).not.toContain('timeline-mark')
    expect(agendaSection).not.toContain('timeline-line')
    const list = agenda.html.slice(agenda.html.indexOf('<ol'), agenda.html.indexOf('</ol>'))
    expect(list.match(/sk-rules/g)).toHaveLength(1)
    expect(styleOf(agenda.html)).toContain(SK_PRIMITIVES_CSS.trim())
    expect(styleOf(agenda.html).indexOf(SK_PRIMITIVES_CSS.trim())).toBeLessThan(styleOf(agenda.html).indexOf(TIMELINE_CSS.trim()))

    const linked = await renderPageHtml({
      ...SECTION_RENDER,
      doc: timelineDoc({ items: [{ ...steps[0], link: { label: 'Write', href: '/contact' } }, steps[1]!] }),
      site,
    })
    expect(linked.html).toContain('class="btn-link"')
    expect(styleOf(linked.html)).toContain(SK_PRIMITIVES_CSS.trim())
  })

  it('keeps the sheet inside the specificity cap, with no counter and no ::before', () => {
    expect(TIMELINE_CSS).not.toMatch(/:where\([^)]*,/)
    expect(TIMELINE_CSS).not.toContain('@keyframes')
    expect(TIMELINE_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(TIMELINE_CSS).not.toMatch(/counter|::before|content:/)
    assertCap(TIMELINE_CSS)
    expect(TIMELINE_CSS).toContain('.timeline-line{--tl-mark:2.75rem}')
    expect(TIMELINE_CSS).toContain('.timeline-milestones{--tl-mark:.75rem}')
    expect(TIMELINE_CSS).not.toContain('.timeline-steps')
    expect(TIMELINE_CSS).toContain(':where(.timeline-line)')
    expect(TIMELINE_CSS.match(/@media/g)).toBeNull()
  })

  it('lets site CSS follow the timeline sheet, after the theme layer', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), theme: 'showcase' as const, customCss: '.timeline{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const rendered = await renderPageHtml({
      ...SECTION_RENDER,
      doc: timelineDoc({ heading: 'How it works', layout: 'steps', items: steps }),
      site: branded,
    })
    const style = styleOf(rendered.html)
    const sheet = style.indexOf(TIMELINE_CSS.trim())
    const theme = style.indexOf('body{font-size:18px;line-height:1.65}')
    expect(theme).toBeGreaterThan(-1)
    expect(sheet).toBeGreaterThan(theme)
    expect(style.indexOf('.timeline{color:var(--ink)}')).toBeGreaterThan(sheet)
    const section = rendered.html.slice(rendered.html.indexOf('<main'), rendered.html.indexOf('</main>'))
    expect(section).not.toContain('data-glass')
  })

  it('uses the same markup shape on the default theme and the showcase theme', async () => {
    const props = { heading: 'How it works', layout: 'milestones' as const, items: steps }
    const def = await renderPageHtml({ ...SECTION_RENDER, doc: timelineDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'default' } } })
    const show = await renderPageHtml({ ...SECTION_RENDER, doc: timelineDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'showcase' } } })
    const slice = (html: string) => html.slice(html.indexOf('<section class="section timeline-line timeline-milestones"'), html.indexOf('</section>'))
    expect(slice(show.html)).toBe(slice(def.html))
  })

  it('matches a golden for every layout, and stays out of the all-blocks page', () => {
    expect(TIMELINE_LAYOUT_CASES.map((entry) => entry.name)).toEqual(['timeline-steps', 'timeline-milestones', 'timeline-agenda'])
    const all = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!
    expect(all.doc.blocks.some((block) => block.type === 'Timeline')).toBe(false)
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'Timeline', props: { heading: 'How it works', items: steps } },
    }])
    expect(added.doc.blocks[0]!.props.layout).toBe('steps')
    const id = added.doc.blocks[0]!.id
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'agenda' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('agenda')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('steps')
  })

  it('fills a planned timeline from the section name, with no invented date', () => {
    const composed = composePageFromPlan(pagePlanSchema.parse({
      title: 'Visit',
      template: 'standard',
      purpose: 'Explain a visit',
      audience: 'Visitors',
      usage: 'standard',
      cta: { kind: 'none' },
      tone: 'neutral',
      sections: [{ type: 'how it works', purpose: 'The steps of a visit' }],
      summary: 'A visit page.',
    }))
    const block = composed.blocks.find((entry) => entry.type === 'Timeline')
    expect(block).toBeTruthy()
    expect(registry.validate({ id: 'b_tl01', type: 'Timeline', v: 1, props: block!.props }).ok).toBe(true)
    expect(JSON.stringify(block!.props)).toContain(PLACEHOLDER_MARK)
    expect(JSON.stringify(block!.props)).not.toMatch(/\b(19|20)\d{2}\b/)
  })
})

describe('timeline for an agent', () => {
  it('uses the same draft ops as the editor, and discards the layout change', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['Timeline'] })
    expect(listed.components[0].fields_guidance).toContain('layout is steps')
    expect(listed.components[0].avoid_when).toMatch(/invent a date/i)

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    expect(await code(() => call(w, 'add_component', {
      path: '/events',
      type: 'Timeline',
      props: { items: [{ title: 'Only one' }] },
      reason: 'A list with one step.',
    }, publisher.agent))).toBe('validation_failed')

    const added = call(w, 'add_component', {
      path: '/events',
      type: 'Timeline',
      props: { heading: 'How it works', items: steps },
      reason: 'The owner described these two steps.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Timeline').block_id

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'milestones' },
      reason: 'The owner asked for a history line.',
    }, publisher.agent)
    expect(call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Timeline').props.layout).toBe('milestones')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    expect(call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Timeline').props.layout).toBe('steps')

    const created = call(w, 'create_pages', {
      pages: [{
        title: 'Open day',
        page_type: 'standard',
        slug: 'open-day',
        sections: [{ type: 'Timeline', props: { heading: 'The day', layout: 'agenda', items: [{ when: '10:00', title: 'Doors' }, { title: 'Close' }] } }],
      }],
      reason: 'The owner gave this programme.',
    }, publisher.agent)
    expect(created.result.pages_created[0].path).toBe('/open-day')
    const page = call(w, 'get_page', { path: '/open-day' })
    expect(page.sections[0]).toMatchObject({ type: 'Timeline', props: { layout: 'agenda' } })
  })
})
