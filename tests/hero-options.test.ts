import { describe, expect, it } from 'vitest'
import { visibleFieldsForBlock } from '../app/utils/block-fields'
import { renderPageHtml } from '../server/services/render'
import { Hero } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { runChecks } from '../shared/checks'
import { emptyPageDoc } from '../shared/page'
import { HERO_OPTIONS_CSS } from '../shared/theme-css'
import { HERO_OPTION_CASES, SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'
import { IMG } from './helpers'
import { addToken, callOperation, world, type World } from './agent-helpers'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const heroSample = Hero.sample as Record<string, unknown>
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

function heroDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_hero', type: 'Hero', v: 1, props }]
  return doc
}

function styleOf(html: string): string {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (style === undefined) throw new Error('missing style tag')
  return style
}

describe('hero options', () => {
  it('keeps omitted options valid and rejects an unknown value', () => {
    expect(registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', image: IMG } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', image: IMG, phone: 'stack', ink: 'dark', panel: 'card' } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', image: IMG, phone: 'beside' } }).ok).toBe(false)
    expect(Hero.props.safeParse({ ...heroSample, size: 'photo' }).success).toBe(true)
  })

  it('leaves a default cover byte-identical and without the options sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: heroDoc(heroSample), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: heroDoc({ ...heroSample, phone: 'overlay', ink: 'light', align: 'start', place: 'bottom', panel: 'none', headline: 'lines', frame: 'bleed' }),
      site,
    })
    expect(omitted.html).toContain('<section class="hero"')
    expect(styleOf(omitted.html)).not.toContain('.hero-phone-stack')
    expect(omitted.html).toContain('rel="preload"')
    expect(explicit.html).toBe(omitted.html)
    expect(styleOf(explicit.html)).not.toContain(HERO_OPTIONS_CSS.trim())
  })

  it('draws stack, dark ink, run-in, inset, pair, card and photo height', async () => {
    for (const entry of HERO_OPTION_CASES) {
      const rendered = await renderPageHtml({ ...SECTION_RENDER, doc: entry.doc, site: entry.site })
      expect(styleOf(rendered.html)).toContain(HERO_OPTIONS_CSS.trim())
      expect(rendered.html).toContain('rel="preload"')
      expect(rendered.html).toMatch(/<h1>/)
      expect(rendered.html.match(/<h1>/g)).toHaveLength(1)
    }
    const stack = await renderPageHtml({ ...SECTION_RENDER, doc: HERO_OPTION_CASES[0]!.doc, site })
    expect(stack.html).toContain('hero-phone-stack')
    expect(stack.html).toContain('hero-ink-dark')
    expect(stack.html).toContain('hero-run-in')
    expect(stack.html).toContain('hero-band')
    expect(stack.html).toContain('hero-photo')
    expect(stack.html).toContain('<p class="hero-sub">Help them today.</p>')
    expect(stack.html).toContain('<h1>Street animals need our protection.</h1>')

    const inset = await renderPageHtml({ ...SECTION_RENDER, doc: HERO_OPTION_CASES[1]!.doc, site })
    expect(inset.html).toContain('hero-inset')
    expect(inset.html).toContain('hero-pair')

    const panel = await renderPageHtml({ ...SECTION_RENDER, doc: HERO_OPTION_CASES[2]!.doc, site })
    expect(panel.html).toContain('hero-panel')
    expect(panel.html).toContain('hero-place-center')
  })

  it('warns when a split hero stores a cover option, and when a run-in has no subheading', () => {
    const split = runChecks(heroDoc({ ...heroSample, layout: 'split', phone: 'stack', ink: 'dark' }), registry, null)
    expect(split.warnings.some((warning) => warning.message.includes('does not draw phone and ink'))).toBe(true)

    const runIn = runChecks(heroDoc({ heading: 'Keep them warm', image: heroSample.image, headline: 'run-in' }), registry, null)
    expect(runIn.warnings).toContainEqual({
      path: 'blocks.0.props.headline',
      message: 'A run-in or side-by-side headline needs a subheading. The heading stays the h1.',
    })

    const stackedTone = runChecks(heroDoc({ ...heroSample, phone: 'stack', tone: 'accent' }), registry, null)
    expect(stackedTone.warnings.some((warning) => warning.path.endsWith('.tone'))).toBe(false)

    const videoPhoto = runChecks(heroDoc({ ...heroSample, mode: 'video', video: 'med_00000000000000000000000002', size: 'photo' }), registry, null)
    expect(videoPhoto.warnings.some((warning) => warning.path.endsWith('.size'))).toBe(true)
  })

  it('shows cover options in the inspector and hides them on a text hero', () => {
    const cover = visibleFieldsForBlock('Hero', {}).map((field) => field.name)
    expect(cover).toEqual(expect.arrayContaining(['phone', 'ink', 'align', 'place', 'panel', 'headline', 'frame']))
    expect(visibleFieldsForBlock('Hero', {}).find((field) => field.name === 'phone')?.label).toBe('Phone layout')
    const text = visibleFieldsForBlock('Hero', { layout: 'text' }).map((field) => field.name)
    expect(text).toContain('headline')
    expect(text).not.toContain('phone')
  })

  it('uses the breakpoint scale and logical properties', () => {
    expect(HERO_OPTIONS_CSS).toContain('@media (max-width:699px)')
    expect(HERO_OPTIONS_CSS).toContain('@media (min-width:700px)')
    expect(HERO_OPTIONS_CSS).toContain('margin-inline')
    expect(HERO_OPTIONS_CSS).not.toMatch(/@media[^{]*max-width:\s*(?!699|479|1023|1199)\d+px/)
    expect(HERO_OPTIONS_CSS).not.toContain('@keyframes')
  })
})

describe('hero options for an agent', () => {
  it('describes the new fields in list_components', async () => {
    const w = await world()
    const listed = call(w, 'list_components', { types: ['Hero'] })
    expect(listed.components[0].fields_guidance).toContain('phone is overlay')
    expect(listed.components[0].fields_guidance).toContain('ink is light')
    expect(listed.components[0].fields_guidance).toContain('panel is none or card')
    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const hero = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Hero')
    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: hero.block_id,
      props: { phone: 'stack', ink: 'dark' },
      reason: 'The owner asked for words above the photo on a phone.',
    }, publisher.agent)
    expect(edited.change.id).toMatch(/^chg_/)
    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
  })
})
