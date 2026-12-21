import { parse, walk, generate, type CssNode } from 'css-tree'
import { describe, expect, it } from 'vitest'
import { visibleFieldsForBlock } from '../app/utils/block-fields'
import { renderPageHtml } from '../server/services/render'
import { Hero } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { runChecks } from '../shared/checks'
import { defaultBrandDoc } from '../shared/brand'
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

type Specificity = [number, number, number]

function add(a: Specificity, b: Specificity): Specificity {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

/** Compare (a, b, c) left to right. Negative when `a` is the weaker selector. */
function compare(a: Specificity, b: Specificity): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return 0
}

function childrenOf(node: CssNode): CssNode[] {
  const kids = node.children
  if (!kids) return []
  return Array.isArray(kids) ? kids : kids.toArray()
}

function nameOf(node: CssNode): string {
  return typeof node.name === 'string' ? node.name.toLowerCase() : ''
}

/** CSS specificity. :where() adds nothing; :is(), :not() and :has() take their strongest argument. */
function specificity(selector: CssNode): Specificity {
  let total: Specificity = [0, 0, 0]
  const visit = (node: CssNode) => {
    if (node.type === 'Selector' || node.type === 'SelectorList') {
      childrenOf(node).forEach(visit)
    } else if (node.type === 'IdSelector') {
      total = add(total, [1, 0, 0])
    } else if (node.type === 'ClassSelector' || node.type === 'AttributeSelector') {
      total = add(total, [0, 1, 0])
    } else if (node.type === 'PseudoElementSelector' || (node.type === 'TypeSelector' && node.name !== '*')) {
      total = add(total, [0, 0, 1])
    } else if (node.type === 'PseudoClassSelector') {
      const name = nameOf(node)
      if (name === 'where') return
      if (['is', 'not', 'has', 'nth-child', 'nth-last-child'].includes(name) && node.children) {
        let strongest: Specificity = [0, 0, 0]
        for (const child of childrenOf(node)) {
          const value = specificity(child)
          if (compare(value, strongest) > 0) strongest = value
        }
        total = add(total, strongest)
        return
      }
      total = add(total, [0, 1, 0])
    }
  }
  visit(selector)
  return total
}

/**
 * The plain section rule an owner writes for the same subject, scoped by the renderer.
 * A rule on the hero itself (`&`, or `&::after`) is the section attribute alone. A rule on something
 * inside the hero is that attribute plus the subject's own compound, such as `& .hero-inner` or `& h1`.
 */
function sectionRuleFor(selector: CssNode): string {
  if (selector.type !== 'Selector') throw new Error('expected a selector')
  const nodes = childrenOf(selector)
  let lastCombinator = -1
  nodes.forEach((node, index) => {
    if (node.type === 'Combinator') lastCombinator = index
  })
  const subject = nodes.slice(lastCombinator + 1)
  const pseudo = subject.filter((node) => node.type === 'PseudoElementSelector').map((node) => generate(node)).join('')
  if (lastCombinator < 0) return `[data-sb-css="b_hero"]${pseudo}`
  // The subject keeps its classes, element and pseudo-elements. A :where() in the subject adds nothing either way.
  const own = subject.filter((node) => node.type !== 'PseudoClassSelector' || nameOf(node) !== 'where').map((node) => generate(node)).join('')
  return `[data-sb-css="b_hero"] ${own}`
}

function selectorSpecificity(text: string): Specificity {
  // The local css-tree types only parse a stylesheet, so wrap the selector in a rule and read it back.
  const rule = childrenOf(parse(`${text}{}`))[0]
  const selector = rule?.prelude ? childrenOf(rule.prelude)[0] : undefined
  if (!selector) throw new Error(`Could not parse ${text}`)
  return specificity(selector)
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

  it('keeps every option selector at or below the plain section rule for the same subject', () => {
    expect(HERO_OPTIONS_CSS).not.toMatch(/:where\([^)]*,/)
    const selectors: CssNode[] = []
    walk(parse(HERO_OPTIONS_CSS), (node) => {
      if (node.type === 'Rule' && node.prelude) selectors.push(...childrenOf(node.prelude))
    })
    expect(selectors.length).toBeGreaterThan(40)
    for (const selector of selectors) {
      const option = specificity(selector)
      const section = selectorSpecificity(sectionRuleFor(selector))
      expect(compare(option, section), `${generate(selector)} (${option.join(',')}) beats ${sectionRuleFor(selector)} (${section.join(',')})`).toBeLessThanOrEqual(0)
    }
    // The bounds the comment names, measured on the scoped selectors the renderer emits.
    expect(selectorSpecificity('[data-sb-css="b_hero"]')).toEqual([0, 1, 0])
    expect(selectorSpecificity('[data-sb-css="b_hero"] h1')).toEqual([0, 1, 1])
    expect(selectorSpecificity('[data-sb-css="b_hero"] .hero-inner')).toEqual([0, 2, 0])
    expect(selectorSpecificity('[data-sb-css="b_hero"] .btn')).toEqual([0, 2, 0])
  })

  it('lets section CSS repaint a panel card, and keeps brand CSS between the options and the section', async () => {
    const doc = heroDoc({ ...heroSample, panel: 'card' })
    doc.blocks[0]!.css = '& .hero-inner { background: red } & h1 { color: red } & .btn { margin-top: 3rem } & { outline: 1px solid red }'
    const brand = { ...defaultBrandDoc(), customCss: '.hero-inner { background: blue }' }
    const rendered = await renderPageHtml({ ...SECTION_RENDER, doc, site: { ...site, brand } })
    const css = styleOf(rendered.html)
    const panel = css.indexOf('.hero:where(.hero-panel) .hero-inner{background:var(--surface)')
    const siteAt = css.indexOf('.hero-inner{background:blue}')
    const section = css.indexOf('[data-sb-css="b_hero"] .hero-inner{background:red}')
    expect(panel).toBeGreaterThan(0)
    expect(siteAt).toBeGreaterThan(panel)
    expect(section).toBeGreaterThan(siteAt)
    expect(rendered.html).toContain('data-sb-css="b_hero"')

    // Equal specificity and later in the sheet, so the section rule wins. A higher option rule would not.
    const panelRule = selectorSpecificity('.hero:where(.hero-panel) .hero-inner')
    const sectionRule = selectorSpecificity('[data-sb-css="b_hero"] .hero-inner')
    expect(panelRule).toEqual([0, 2, 0])
    expect(compare(panelRule, sectionRule)).toBeLessThanOrEqual(0)
    expect(compare(selectorSpecificity('.hero.hero-panel .hero-inner'), sectionRule)).toBeGreaterThan(0)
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
