import { describe, expect, it } from 'vitest'
import { fieldsForBlock, visibleFieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { CallToAction } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { pagePlanSchema } from '../shared/page-brief'
import { resolveBlockType, validateAndRepairBlock } from '../shared/page-compose'
import { emptyPageDoc } from '../shared/page'
import { CTA_LAYOUT_CSS, SHAPE_HEADING_CSS, SK_PRIMITIVES_CSS, THEME_CSS } from '../shared/theme-css'
import { themeLayerCss } from '../shared/themes'
import { CTA_LAYOUT_CASES, SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

const button = { label: 'Donate', href: '#donate' }

function ctaDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_cta', type: 'CallToAction', v: 1, props }]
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

const plan = pagePlanSchema.parse({
  title: 'Winter appeal',
  template: 'standard',
  usage: 'standard',
  summary: 'A short closing ask.',
})

describe('call to action layouts', () => {
  it('keeps band as the default and rejects an unknown layout', () => {
    const band = registry.validate({ id: 'b_test1', type: 'CallToAction', v: 1, props: { heading: 'Help them', button } })
    expect(band.ok).toBe(true)
    if (band.ok) expect(band.props.layout).toBe('band')
    expect(registry.validate({ id: 'b_test1', type: 'CallToAction', v: 1, props: { heading: 'Help them', button, layout: 'split' } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'CallToAction', v: 1, props: { heading: 'Help them', button, layout: 'panel' } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'CallToAction', v: 1, props: { heading: 'Help them', button, layout: 'banner' } }).ok).toBe(false)

    const fields = fieldsForBlock('CallToAction')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'layout', 'text', 'button', 'tone'])
    expect(fields.find((field) => field.name === 'layout')).toMatchObject({ label: 'Layout', kind: 'enum', options: ['band', 'split', 'panel'] })
    expect(visibleFieldsForBlock('CallToAction', {}).find((field) => field.name === 'layout')?.options).toEqual(['band', 'split', 'panel'])
    expect(CallToAction.ai?.fields).toContain('split')
    expect(CallToAction.ai?.fields).toContain('panel')
    expect(CallToAction.ai?.avoidWhen).toContain('same layout')
  })

  it('repairs a bad layout through the existing alias, and keeps a real one', () => {
    expect(resolveBlockType('cta')).toBe('CallToAction')
    expect(resolveBlockType('call to action')).toBe('CallToAction')
    const kept = validateAndRepairBlock('CallToAction', { heading: 'Help them', button, layout: 'split' }, registry, {}, plan)
    expect(kept?.repaired).toBe(false)
    expect(kept?.props.layout).toBe('split')
    const repaired = validateAndRepairBlock('cta', { heading: 'Help them', button, layout: 'banner' }, registry, {}, plan)
    expect(repaired?.repaired).toBe(true)
    expect(repaired?.type).toBe('CallToAction')
    expect(repaired?.props.layout).toBe('band')
  })

  it('renders omitted props the same as band, with no new sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: ctaDoc(CallToAction.sample as Record<string, unknown>), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: ctaDoc({ ...(CallToAction.sample as Record<string, unknown>), layout: 'band' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    const style = styleOf(omitted.html)
    expect(style).not.toContain(CTA_LAYOUT_CSS.trim())
    expect(style).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(omitted.html).toContain('class="cta-band tone-accent"')
    expect(omitted.html).toContain('<h2>')
    expect(omitted.html).not.toContain('<h1>')
    const body = omitted.html.slice(omitted.html.indexOf('<body'), omitted.html.indexOf('</body>'))
    expect(body).not.toContain('cta-open')
    expect(body).not.toContain('cta-split')
    expect(body).not.toContain('cta-panel')
    expect(body).not.toContain('cta-copy')
    expect(omitted.html).not.toMatch(/<script src=/)
  })

  it('draws split and panel, and keeps the heading an h2 before the button', async () => {
    const props = { heading: 'Help them', text: 'A short line.', button, tone: 'accent' as const }
    const split = await renderPageHtml({ ...SECTION_RENDER, doc: ctaDoc({ ...props, layout: 'split' }), site })
    expect(split.html).toContain('class="cta-open cta-split tone-accent"')
    const splitSection = split.html.slice(split.html.indexOf('<main'), split.html.indexOf('</main>'))
    expect(splitSection).not.toContain('cta-band')
    expect(splitSection).not.toContain('sk-center')
    const splitBody = split.html.slice(split.html.indexOf('class="cta-open cta-split'), split.html.indexOf('</section>'))
    expect(splitBody.indexOf('<h2>')).toBeLessThan(splitBody.indexOf('class="btn"'))
    expect(splitBody).not.toContain('<h3')
    expect(styleOf(split.html)).toContain(CTA_LAYOUT_CSS.trim())
    expect(styleOf(split.html)).not.toContain(SK_PRIMITIVES_CSS.trim())

    const panel = await renderPageHtml({ ...SECTION_RENDER, doc: ctaDoc({ ...props, layout: 'panel' }), site })
    expect(panel.html).toContain('class="cta-open cta-panel sk-center tone-accent"')
    expect(panel.html).toContain('class="cta-copy"')
    const panelBody = panel.html.slice(panel.html.indexOf('class="cta-open cta-panel'), panel.html.indexOf('</section>'))
    expect(panelBody.indexOf('<h2>')).toBeLessThan(panelBody.indexOf('class="btn"'))
    expect(styleOf(panel.html)).toContain(CTA_LAYOUT_CSS.trim())
    expect(styleOf(panel.html)).toContain(SK_PRIMITIVES_CSS.trim())
    expect(styleOf(panel.html).indexOf(CTA_LAYOUT_CSS.trim())).toBeGreaterThan(styleOf(panel.html).indexOf(SK_PRIMITIVES_CSS.trim()))

    const quiet = await renderPageHtml({ ...SECTION_RENDER, doc: ctaDoc({ heading: 'Talk to us', button, layout: 'split', tone: 'primary' }), site })
    expect(quiet.html).toContain('class="cta-open cta-split tone-primary"')
    expect(quiet.html).not.toContain('<p>')
  })

  it('keeps the sheet inside the specificity cap, with one shared rule for both layouts', () => {
    expect(CTA_LAYOUT_CSS).not.toMatch(/:where\([^)]*,/)
    expect(CTA_LAYOUT_CSS).not.toContain('@keyframes')
    expect(CTA_LAYOUT_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(CTA_LAYOUT_CSS).not.toMatch(/(^|[{;])order:/)
    assertCap(CTA_LAYOUT_CSS)
    expect(CTA_LAYOUT_CSS).toContain('.cta-open{')
    expect(CTA_LAYOUT_CSS).toContain('--cta-bg:var(--paper)')
    expect(CTA_LAYOUT_CSS).toContain(':where(.cta-open).tone-accent{')
    expect(CTA_LAYOUT_CSS).toContain('.cta-panel{--cta-bg:transparent')
    expect(CTA_LAYOUT_CSS).toContain(':where(.cta-open) .btn{min-height:48px')
    expect(CTA_LAYOUT_CSS).not.toContain('.cta-split')
    expect(CTA_LAYOUT_CSS).not.toContain('letter-spacing')
    expect(CTA_LAYOUT_CSS.match(/color-mix\(/g)).toHaveLength(1)
    expect(CTA_LAYOUT_CSS.match(/@media/g)).toHaveLength(1)
    expect(CTA_LAYOUT_CSS).not.toMatch(/--cta-btn(?!-place)/)
    expect(CTA_LAYOUT_CSS).not.toContain('--cta-ink')
  })

  it('keeps every call-to-action band selector at the cap', () => {
    const sources = [THEME_CSS, themeLayerCss('showcase'), ...Object.values(SHAPE_HEADING_CSS)]
    const seen: string[] = []
    for (const css of sources) {
      for (const line of css.split('\n')) {
        if (!line.includes('.cta-band') || !line.includes('{') || line.trim().startsWith('@')) continue
        for (const selector of line.slice(0, line.indexOf('{')).split(',')) {
          if (!selector.includes('.cta-band')) continue
          seen.push(selector.trim())
          const [a, b, c] = specificity(selector.trim())
          expect(a, selector).toBe(0)
          expect(b, selector).toBeLessThanOrEqual(1)
          expect(c, selector).toBeLessThanOrEqual(1)
        }
      }
    }
    expect(seen).toEqual(expect.arrayContaining([
      ':where(.cta-band) .btn',
      ':where(.cta-band).tone-accent',
      ':where(.cta-band.tone-accent) a.btn',
      '.cta-band h2',
    ]))
  })

  it('lets site CSS follow the call to action sheet, after the dark section and the theme layer, and keeps the glass hook', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), theme: 'showcase' as const, customCss: '.cta-open{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const doc = emptyPageDoc('Sections')
    doc.blocks = [
      { id: 'b_dark', type: 'Quote', v: 1, props: { text: 'A line.', attribution: 'A volunteer', background: 'dark' } },
      { id: 'b_cta', type: 'CallToAction', v: 1, props: { heading: 'Help them', text: 'A short line.', button, layout: 'panel', tone: 'accent' } },
    ]
    const rendered = await renderPageHtml({ ...SECTION_RENDER, doc, site: branded })
    const style = styleOf(rendered.html)
    const sheet = style.indexOf(CTA_LAYOUT_CSS.trim())
    const theme = style.indexOf(':where(.cta-band).tone-accent{background:radial-gradient')
    const dark = style.indexOf('.bg-dark{')
    expect(theme).toBeGreaterThan(-1)
    expect(dark).toBeGreaterThan(theme)
    expect(sheet).toBeGreaterThan(dark)
    expect(style.indexOf('.btn:where([data-glass-ready])')).toBeGreaterThan(sheet)
    expect(style.indexOf('.cta-open{color:var(--ink)}')).toBeGreaterThan(sheet)
    expect(rendered.html).toContain('class="cta-open cta-panel sk-center tone-accent"')
    expect(rendered.html).toContain('<a class="btn" href="#donate" data-glass="button">')
    expect(rendered.html).toContain('class="quote')
    const panelAt = rendered.html.indexOf('cta-panel')
    const darkAt = rendered.html.indexOf('bg-dark')
    expect(rendered.html.slice(panelAt, panelAt + 80)).not.toContain('bg-dark')
    expect(darkAt).toBeGreaterThan(-1)
  })

  it('uses the same markup shape on the default theme and the showcase theme', async () => {
    const props = { heading: 'Help them', text: 'A short line.', button, layout: 'split' as const, tone: 'accent' as const }
    const def = await renderPageHtml({ ...SECTION_RENDER, doc: ctaDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'default' } } })
    const show = await renderPageHtml({ ...SECTION_RENDER, doc: ctaDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'showcase' } } })
    const slice = (html: string) => html.slice(html.indexOf('<section class="cta-open cta-split tone-accent"'), html.indexOf('</section>'))
    expect(slice(show.html)).toBe(slice(def.html))
  })

  it('matches a golden for every layout', () => {
    expect(CTA_LAYOUT_CASES.map((entry) => entry.name)).toEqual(['cta-band', 'cta-split', 'cta-panel'])
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'CallToAction', props: { heading: 'Help them', button } },
    }])
    expect(added.doc.blocks[0]!.props.layout).toBe('band')
    const id = added.doc.blocks[0]!.id
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'split' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('split')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('band')
  })
})

describe('call to action layouts for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['CallToAction'] })
    expect(listed.components[0].fields_guidance).toContain('layout is band')
    expect(listed.components[0].use_when).toContain('split for the heading')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'CallToAction',
      props: { heading: 'Help them', button },
      reason: 'The owner asked for a closing ask.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'CallToAction').block_id

    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'banner' },
      reason: 'Try a layout that does not exist.',
    }, publisher.agent))).toBe('validation_failed')

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'panel' },
      reason: 'The owner asked for an inset card.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'CallToAction')
    expect(draft.props.layout).toBe('panel')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'CallToAction')
    expect(restored.props.layout).toBe('band')
  })
})
