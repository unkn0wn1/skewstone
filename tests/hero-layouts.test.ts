import { describe, expect, it } from 'vitest'
import { visibleFieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { IMG, setup } from './helpers'
import { Hero, SAMPLE_MEDIA_ID } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { emptyPageDoc } from '../shared/page'
import { defaultSitePartDoc, type HeaderDoc, type MenuDoc } from '../shared/site-parts'
import { HERO_LAYOUT_CSS } from '../shared/theme-css'
import { HERO_LAYOUT_CASES, SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const heroSample = Hero.sample as Record<string, unknown>
const HALF_SIZES = '(min-width: 1160px) 560px, (min-width: 700px) 50vw, 100vw'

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

function sectionClass(html: string): string {
  const match = html.match(/<section class="([^"]+)"/)
  if (!match) throw new Error('missing section')
  return match[1]!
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

function overHeroSite(): SiteRenderContext {
  const menu: MenuDoc = {
    schemaVersion: 1,
    items: [{ id: 'b_home0001', label: 'Home', target: { type: 'url', url: '/' }, children: [] }],
  }
  const header: HeaderDoc = {
    ...(defaultSitePartDoc('header') as HeaderDoc),
    style: 'simple',
    menuKey: 'main',
    overHero: true,
    cta: { label: 'Donate', target: { type: 'url', url: '/donate' } },
  }
  return {
    ...site,
    header: { id: 'sp_header', doc: header },
    menus: { main: { id: 'sp_menu', doc: menu } },
  }
}

describe('hero layouts', () => {
  it('requires a photo except on a text hero, and keeps cover as the default', () => {
    const cover = registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', image: IMG } })
    expect(cover.ok).toBe(true)
    if (cover.ok) expect(cover.props.layout).toBe('cover')

    const text = registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', layout: 'text', eyebrow: 'This season' } })
    expect(text.ok).toBe(true)

    const missing = registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', layout: 'split' } }, 'blocks.0.props')
    expect(missing.ok).toBe(false)
    if (!missing.ok) {
      expect(missing.issues.find((issue) => issue.path.endsWith('.image'))?.message).toBe('Add a photo.')
    }
    const coverMissing = registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm' } }, 'blocks.0.props')
    expect(coverMissing.ok).toBe(false)
    if (!coverMissing.ok) expect(coverMissing.issues.some((issue) => issue.path.endsWith('.image'))).toBe(true)

    expect(registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', image: IMG, layout: 'banner' } }).ok).toBe(false)
    expect(registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', layout: 'text', eyebrow: 'x'.repeat(41) } }).ok).toBe(false)
    expect(registry.validate({
      id: 'b_test1',
      type: 'Hero',
      v: 1,
      props: { heading: 'Keep them warm', layout: 'text', secondary: { label: 'Our work' } },
    }).ok).toBe(false)

    const shown = visibleFieldsForBlock('Hero', { layout: 'text' }).map((field) => field.name)
    expect(shown).not.toContain('image')
    expect(visibleFieldsForBlock('Hero', { layout: 'split' }).find((field) => field.name === 'image')?.optional).toBe(false)
  })

  it('renders an explicit cover the same as a hero that omits layout, with no layout sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: heroDoc(heroSample), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: heroDoc({ ...heroSample, layout: 'cover', tone: 'accent', eyebrow: 'Winter appeal' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    expect(styleOf(omitted.html)).not.toContain('.hero-open')
    expect(sectionClass(omitted.html).split(' ')).toContain('hero')
    expect(omitted.html).toContain('rel="preload"')
  })

  it('draws split and text, and preloads only the split photo', async () => {
    for (const entry of HERO_LAYOUT_CASES) {
      const rendered = await renderPageHtml({ ...SECTION_RENDER, doc: entry.doc, site: entry.site })
      const style = styleOf(rendered.html)
      expect(style).toContain(HERO_LAYOUT_CSS.trim())
      expect(rendered.html).not.toContain('/hero.js')
      const classes = sectionClass(rendered.html).split(' ')
      expect(classes).toContain('hero-open')
      expect(classes).not.toContain('hero')
      const tone = entry.name.endsWith('neutral') ? 'hero-band' : entry.name.endsWith('accent') ? 'hero-accent' : null
      if (tone) expect(classes).toContain(tone)
      else expect(classes).not.toContain('hero-band')
      if (entry.name.startsWith('hero-text')) {
        expect(rendered.html).not.toContain('<img')
        expect(rendered.html).not.toContain('rel="preload"')
        expect(classes).toContain('hero-text')
      } else {
        expect(rendered.html).toContain('class="hero-photo"')
        expect(rendered.html).toContain('alt="A rescued puppy wrapped in a blanket"')
        expect(rendered.html).toContain('loading="eager"')
        expect(rendered.html).toContain('fetchpriority="high"')
        expect(rendered.html).toContain(`sizes="${HALF_SIZES}"`)
        expect(rendered.html).toContain(`<link rel="preload" as="image" href="/media/${SAMPLE_MEDIA_ID}-640.avif"`)
        expect(rendered.html).toContain(`<link rel="preload" as="image" href="/media/${SAMPLE_MEDIA_ID}-1280.avif"`)
        expect(classes).toContain('hero-split')
      }
      expect(rendered.html).toContain('<h1>')
    }

    const accent = HERO_LAYOUT_CASES.find((entry) => entry.name === 'hero-text-accent')!
    const accentHtml = (await renderPageHtml({ ...SECTION_RENDER, doc: accent.doc, site: accent.site })).html
    expect(accentHtml).toContain('class="eyebrow"')
    expect(accentHtml).toContain('class="hero-btn"')
    expect(accentHtml).toContain('class="hero-btn hero-btn-secondary"')
    expect(accentHtml).not.toContain('class="btn"')
  })

  it('keeps the header solid above a split or text hero', async () => {
    const withHeader = overHeroSite()
    const cover = await renderPageHtml({ ...SECTION_RENDER, doc: heroDoc(heroSample), site: withHeader })
    expect(cover.html).toMatch(/<header class="[^"]*\bjs-over\b/)
    expect(cover.html).toContain('class="over-frame"')

    for (const layout of ['split', 'text'] as const) {
      const props = layout === 'text'
        ? { heading: 'A statement', layout }
        : { ...heroSample, layout }
      const rendered = await renderPageHtml({ ...SECTION_RENDER, doc: heroDoc(props), site: withHeader })
      const body = rendered.html.slice(rendered.html.indexOf('<body'))
      expect(rendered.html).toContain('site-header-over')
      expect(body).not.toMatch(/\bjs-over\b/)
      expect(body).not.toContain('over-frame')
      expect(body).not.toContain('hero-reserve')
      expect(rendered.html).toContain('/header.js')
    }
  })

  it('stays inside the variant specificity cap', () => {
    expect(HERO_LAYOUT_CSS).not.toMatch(/:where\([^)]*,/)
    expect(HERO_LAYOUT_CSS).not.toContain('@keyframes')
    expect(HERO_LAYOUT_CSS).not.toContain('#')
    const rules = HERO_LAYOUT_CSS.split('\n').filter((line) => line.includes('{') && !line.trim().startsWith('@'))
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
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'Hero', props: { heading: 'Keep them warm', image: IMG, cta: { label: 'Donate', href: '/donate' } } },
    }])
    const id = added.doc.blocks[0]!.id
    expect(added.doc.blocks[0]!.props.layout).toBe('cover')
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'split', eyebrow: 'Winter appeal' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('split')
    expect(edited.doc.blocks[0]!.props.eyebrow).toBe('Winter appeal')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('cover')
    expect(undone.doc.blocks[0]!.props.eyebrow).toBeUndefined()

    const text = applyPageOps(ctx, editor, page.id, undone.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'text' },
      unset: ['image'],
    }])
    expect(text.doc.blocks[0]!.props.layout).toBe('text')
    expect(text.doc.blocks[0]!.props.image).toBeUndefined()
  })
})

describe('hero layouts for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['Hero'] })
    expect(listed.components[0].fields_guidance).toContain('layout is cover, split or text')
    expect(listed.components[0].use_when).toContain('text when the page should open on a statement')

    const hero = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Hero')
    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: hero.block_id,
      props: { layout: 'split' },
      unset: ['image'],
      reason: 'A split opening needs its photo.',
    }))).toBe('validation_failed')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: hero.block_id,
      props: { layout: 'text', eyebrow: 'This season' },
      unset: ['image'],
      reason: 'The owner asked for a statement with no photo.',
    }, publisher.agent)
    expect(edited.change.id).toMatch(/^chg_/)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Hero')
    expect(draft.props.layout).toBe('text')
    expect(draft.props.image).toBeUndefined()
    expect(draft.props.eyebrow).toBe('This season')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Hero')
    expect(restored.props.layout).toBe('cover')
    expect(restored.props.image).toBeTruthy()
  })
})
