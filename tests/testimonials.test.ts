import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blockCatalog, fieldsForBlock, imageSlotFor, setPluginCatalog } from '../app/utils/block-fields'
import { scopeThemeCss } from '../app/utils/theme-css'
import { testRenderPlugin } from '../server/services/plugins/render-check'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../server/services/render'
import { AppError } from '../server/services/errors'
import { Testimonials, SAMPLE_MEDIA_ID } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { GLASS_STEP_ASIDE_CSS } from '../shared/glass'
import { composePageFromPlan, resolveBlockType } from '../shared/page-compose'
import { emptyPageDoc } from '../shared/page'
import { PLACEHOLDER_MARK, pagePlanSchema } from '../shared/page-brief'
import { blockDefinitions } from '../shared/plugins/manifest'
import { packSource } from '../shared/plugins/repo'
import { TESTIMONIALS_CSS, SK_PRIMITIVES_CSS, darkSectionCss, DEFAULT_THEME_TOKENS } from '../shared/theme-css'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { defaultBrandDoc } from '../shared/brand'

const registry = createDefaultRegistry()
const quote = (name = 'Sample name', extra: Record<string, unknown> = {}) => ({
  quote: 'Sample quote. Replace this with a real quote you have permission to publish.',
  name,
  ...extra,
})

function block(props: Record<string, unknown>) {
  return { id: 'b_quotes01', type: 'Testimonials', v: 1, props }
}

function media(): MediaCatalogEntry {
  return {
    id: SAMPLE_MEDIA_ID,
    width: 640,
    height: 640,
    alt: null,
    decorative: false,
    status: 'ready',
    kind: 'image',
    mime: 'image/jpeg',
    cropRatios: ['1:1'],
  }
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
    pagesById: {},
    media: { [SAMPLE_MEDIA_ID]: media() },
    mediaComplete: true,
    embeds: {},
    ...overrides,
  }
}

function page(props: Record<string, unknown>, id = 'b_quotes01') {
  const doc = emptyPageDoc('Words')
  doc.blocks = [{ ...block(props), id }]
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

const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

describe('testimonials validation', () => {
  it('accepts one to nine quotes, defaults the layout to cards, and keeps feature to one quote', () => {
    expect(registry.validate(block(Testimonials.sample as Record<string, unknown>)).ok).toBe(true)
    const omitted = registry.validate(block({ items: [quote()] }))
    expect(omitted.ok).toBe(true)
    if (omitted.ok) expect(omitted.props.layout).toBe('cards')

    expect(registry.validate(block({ layout: 'strip', items: [quote(), quote('Sample name')] })).ok).toBe(true)
    expect(registry.validate(block({ layout: 'feature', items: [quote()] })).ok).toBe(true)
    expect(registry.validate(block({ items: Array.from({ length: 9 }, () => quote()) })).ok).toBe(true)

    const empty = registry.validate(block({ items: [] }))
    expect(empty.ok).toBe(false)
    const tooMany = registry.validate(block({ items: Array.from({ length: 10 }, () => quote()) }))
    expect(tooMany.ok).toBe(false)

    const feature = registry.validate(block({ layout: 'feature', items: [quote(), quote()] }))
    expect(feature.ok).toBe(false)
    if (!feature.ok) expect(feature.issues.some((issue) => issue.message === 'Feature shows one quote; use cards for more')).toBe(true)
  })

  it('labels a quote inside the list as Quote, and keeps the story pull quote', () => {
    const items = fieldsForBlock('Testimonials').find((field) => field.name === 'items')
    expect(items).toMatchObject({ kind: 'list', max: 9, label: 'Items' })
    const byName = Object.fromEntries((items?.item ?? []).map((field) => [field.name, field]))
    expect(byName.quote).toMatchObject({ kind: 'textarea', max: 400, label: 'Quote' })
    expect(byName.name).toMatchObject({ kind: 'text', max: 60, label: 'Name' })
    expect(byName.role).toMatchObject({ kind: 'text', max: 80, label: 'Role', optional: true })
    expect(byName.photo).toMatchObject({ kind: 'image', label: 'Photo', optional: true })
    expect(fieldsForBlock('Testimonials').find((field) => field.name === 'layout')?.options).toEqual(['cards', 'feature', 'strip'])
    expect(fieldsForBlock('StoryBeforeAfter').find((field) => field.name === 'quote')?.label).toBe('Pull quote')
    expect(imageSlotFor('Testimonials', 'items.0.photo')).toEqual({ width: 320, height: 320, ratio: '1:1' })
  })
})

describe('testimonials render', () => {
  const two = { heading: 'In their words', items: [quote('Sample name', { role: 'Sample role' }), quote('Sample name')] }

  it('draws a figure and a caption inside the cards list, and no script', async () => {
    const html = (await renderPageHtml({ doc: page(two), pageId: 'pg_quotes', versionId: 'ver_1', path: '/words', site: site() })).html
    expect(html).toContain('<ul class="cards quotes" aria-labelledby="b_quotes01-heading">')
    expect(html).toContain('<li class="card"><figure><blockquote><p>')
    expect(html).toContain('<figcaption><span class="quote-name">Sample name</span><span class="quote-role">Sample role</span></figcaption>')
    expect(html).not.toMatch(/class="[^"]*quotes-feature/)
    expect(html).not.toMatch(/class="[^"]*quotes-strip/)
    expect(html).not.toContain('class="testimonials"')
    expect(html).not.toContain('<script')
    const omitted = (await renderPageHtml({ doc: page({ items: [quote()] }), pageId: 'pg_quotes', versionId: 'ver_1', path: '/words', site: site() })).html
    expect(omitted).toContain('class="cards quotes"')
    expect(omitted).not.toMatch(/class="[^"]*quotes-feature/)
  })

  it('uses the feature and strip classes, and a portrait alt when the photo has none', async () => {
    const feature = (await renderPageHtml({
      doc: page({ layout: 'feature', items: [quote()] }),
      pageId: 'pg_quotes',
      versionId: 'ver_1',
      path: '/words',
      site: site(),
    })).html
    expect(feature).toContain('class="cards quotes quotes-feature"')
    const strip = (await renderPageHtml({
      doc: page({ layout: 'strip', items: [quote(), quote()] }),
      pageId: 'pg_quotes',
      versionId: 'ver_1',
      path: '/words',
      site: site(),
    })).html
    expect(strip).toContain('class="cards quotes quotes-strip"')

    const photo = { media: SAMPLE_MEDIA_ID }
    const blank = (await renderPageHtml({
      doc: page({ items: [quote('Ada', { photo })] }),
      pageId: 'pg_quotes',
      versionId: 'ver_1',
      path: '/words',
      site: site(),
    })).html
    expect(blank).toContain('alt="Portrait of Ada"')
    expect(blank).toContain('class="sk-avatar"')
    const named = (await renderPageHtml({
      doc: page({ items: [quote('Ada', { photo: { media: SAMPLE_MEDIA_ID, alt: 'Ada at the pantry' } })] }),
      pageId: 'pg_quotes',
      versionId: 'ver_1',
      path: '/words',
      site: site(),
    })).html
    expect(named).toContain('alt="Ada at the pantry"')
    expect(named).not.toContain('Portrait of Ada')
  })

  it('emits the sheet after the theme and before site CSS, and the avatar primitive only with a photo', async () => {
    const bare = (await renderPageHtml({
      doc: page(two),
      pageId: 'pg_quotes',
      versionId: 'ver_1',
      path: '/words',
      site: site({ brand: { ...defaultBrandDoc(), customCss: '.zz-site{color:red}' } }),
    })).html
    const style = styleOf(bare)
    const themeAt = style.indexOf('.cards, .tiers')
    const sheetAt = style.indexOf(TESTIMONIALS_CSS.trim())
    const siteAt = style.indexOf('.zz-site')
    expect(themeAt).toBeGreaterThan(-1)
    expect(sheetAt).toBeGreaterThan(themeAt)
    expect(siteAt).toBeGreaterThan(sheetAt)
    expect(style).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(style.indexOf(darkSectionCss(DEFAULT_THEME_TOKENS).trim())).toBe(-1)

    const withPhoto = styleOf((await renderPageHtml({
      doc: page({ items: [quote('Ada', { photo: { media: SAMPLE_MEDIA_ID, alt: 'Ada' } })] }),
      pageId: 'pg_quotes',
      versionId: 'ver_1',
      path: '/words',
      site: site(),
    })).html)
    expect(withPhoto.indexOf(SK_PRIMITIVES_CSS.trim())).toBeGreaterThan(-1)
    expect(withPhoto.indexOf(TESTIMONIALS_CSS.trim())).toBeGreaterThan(withPhoto.indexOf(SK_PRIMITIVES_CSS.trim()))
  })

  it('stays within the specificity cap, and the canvas scoper can prefix every rule', () => {
    expect(TESTIMONIALS_CSS).not.toContain('@keyframes')
    expect(TESTIMONIALS_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    const rules = TESTIMONIALS_CSS.split('\n').filter((line) => line.includes('{') && !line.trim().startsWith('@'))
    expect(rules.length).toBeGreaterThan(0)
    for (const line of rules) {
      expect(line.trim().startsWith(':where(') ? line : line).not.toMatch(/:where\([^)]*,/)
      const selectors = line.slice(0, line.indexOf('{')).split(',')
      for (const selector of selectors) {
        const [a, b, c] = specificity(selector.trim())
        expect(a, selector).toBe(0)
        expect(b, selector).toBeLessThanOrEqual(1)
        expect(c, selector).toBeLessThanOrEqual(1)
      }
    }
    expect(scopeThemeCss(TESTIMONIALS_CSS)).toContain(':where(.sb-canvas) .quotes')
  })

  it('hooks the card and not the quote inside it', async () => {
    const html = (await renderPageHtml({
      doc: page(two),
      pageId: 'pg_quotes',
      versionId: 'ver_1',
      path: '/words',
      site: site({ glass: { enabled: true, types: {} } }),
    })).html
    expect(html).toMatch(/<li class="card"[^>]*data-glass="card"/)
    expect(html).not.toMatch(/<blockquote[^>]*data-glass/)
    expect(html).toContain(GLASS_STEP_ASIDE_CSS.trim())
  })
})

describe('testimonials and the official plugin', () => {
  const packed = packSource(join(dirname(fileURLToPath(import.meta.url)), '../plugins/official/testimonials'))
  const example = packed.manifest.blocks[0]!.example as Record<string, unknown>

  function pluginSection(html: string): string {
    const match = html.match(/<section data-sb-plugin="testimonials\/Testimonials"[\s\S]*?<\/section>/)
    if (!match) throw new Error('missing plugin section')
    return match[0]
  }

  it('keeps both types, and a plugin page renders the plugin markup without the core sheet', async () => {
    const combined = createDefaultRegistry(blockDefinitions(packed.manifest, 'official'))
    expect(combined.get('Testimonials')?.type).toBe('Testimonials')
    expect(combined.get('testimonials/Testimonials')?.type).toBe('testimonials/Testimonials')
    expect(resolveBlockType('testimonials')).toBe('Testimonials')
    expect(resolveBlockType('testimonial')).toBe('Testimonials')
    expect(resolveBlockType('reviews')).toBe('Testimonials')
    expect(resolveBlockType('testimonials/Testimonials')).toBeNull()

    const drawn = await testRenderPlugin({ manifest: packed.manifest, files: packed.files })
    expect(drawn.ok).toBe(true)
    if (!drawn.ok) return
    const runtime = drawn.blocks[0]!
    const pluginDoc = emptyPageDoc('Neighbours')
    pluginDoc.blocks = [{ id: 'b_pluginquotes', type: 'testimonials/Testimonials', v: 1, props: example }]
    const only = (await renderPageHtml({
      doc: pluginDoc,
      pageId: 'pg_plugin',
      versionId: 'ver_1',
      path: '/neighbours',
      site: site({ pluginBlocks: { 'testimonials/Testimonials': runtime } }),
    })).html
    expect(only).toContain('class="testimonials"')
    expect(only).toContain(String((example.items as { quote: string }[])[0]!.quote))
    expect(only).not.toContain('class="quotes')
    expect(styleOf(only)).not.toContain(TESTIMONIALS_CSS.trim())

    const bothDoc = emptyPageDoc('Neighbours')
    bothDoc.blocks = [
      { id: 'b_pluginquotes', type: 'testimonials/Testimonials', v: 1, props: example },
      { id: 'b_quotes01', type: 'Testimonials', v: 1, props: Testimonials.sample as Record<string, unknown> },
    ]
    const both = (await renderPageHtml({
      doc: bothDoc,
      pageId: 'pg_plugin',
      versionId: 'ver_1',
      path: '/neighbours',
      site: site({ pluginBlocks: { 'testimonials/Testimonials': runtime } }),
    })).html
    expect(pluginSection(both)).toBe(pluginSection(only))
    expect(both).toContain('class="cards quotes"')
    expect(styleOf(both)).toContain(TESTIMONIALS_CSS.trim())
  })

  it('lists the two Testimonials buttons as different types', () => {
    setPluginCatalog([{
      type: 'testimonials/Testimonials',
      label: 'Testimonials',
      category: 'Text',
      trust: 'Official',
      version: 1,
      sample: example,
      imageSlots: {},
      fields: [],
    }])
    try {
      const items = blockCatalog().filter((item) => item.label === 'Testimonials')
      expect(items.map((item) => item.type).sort()).toEqual(['Testimonials', 'testimonials/Testimonials'])
      const names = items.map((item) => [item.label, item.plugin ? 'Plugin' : '', item.trust ?? ''].filter(Boolean).join(' '))
      expect(names).toEqual(['Testimonials', 'Testimonials Plugin Official'])
    } finally {
      setPluginCatalog([])
    }
  })
})

describe('testimonials for a person and an agent', () => {
  it('undoes a layout change on the draft, and a story page cannot take the section', () => {
    const { ctx, editor } = setup()
    const { page: made } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, made.id, 0, [{
      op: 'add_block',
      block: { type: 'Testimonials', props: { items: [quote()] } },
    }])
    const id = added.doc.blocks[0]!.id
    expect(added.doc.blocks[0]!.props.layout).toBe('cards')
    const edited = applyPageOps(ctx, editor, made.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'strip' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('strip')
    const undone = undoOp(ctx, editor, made.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('cards')

    const { page: story } = createPage(ctx, editor, { title: 'A story', template: 'story' })
    expect(() => applyPageOps(ctx, editor, story.id, 0, [{
      op: 'add_block',
      block: { type: 'Testimonials', props: { items: [quote()] } },
    }])).toThrow(/isn't allowed/)
  })

  it('uses the same draft op as the editor, and does not rewrite the plugin type', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['Testimonials'] })
    expect(listed.components[0].fields_guidance).toContain('Never invent a quote or a name')
    expect(listed.components[0].fields_guidance).toContain('permission')
    expect(listed.components[0].avoid_when).toContain('Never invent a quote or a name')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'Testimonials',
      props: { heading: 'In their words', items: [quote('Sample name', { role: 'Sample role' })] },
      reason: 'The owner supplied a quote they have permission to publish.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Testimonials').block_id
    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'feature', items: [quote(), quote()] },
      reason: 'Two quotes on a feature layout.',
    }, publisher.agent))).toBe('validation_failed')
    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'strip' },
      reason: 'The owner asked for a row.',
    }, publisher.agent)
    expect(call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Testimonials').props.layout).toBe('strip')
    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    expect(call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Testimonials').props.layout).toBe('cards')

    const packed = packSource(join(dirname(fileURLToPath(import.meta.url)), '../plugins/official/testimonials'))
    w.ctx.registry = createDefaultRegistry(blockDefinitions(packed.manifest, 'official'))
    const both = call(w, 'list_components', { types: ['Testimonials', 'testimonials/Testimonials'], detail: 'summary' })
    expect(both.components.map((component: { type: string }) => component.type).sort()).toEqual(['Testimonials', 'testimonials/Testimonials'])
    try {
      call(w, 'add_component', {
        path: '/events',
        type: 'testimonials/Testimonials',
        props: packed.manifest.blocks[0]!.example,
        reason: 'The plugin section.',
      }, publisher.agent)
      throw new Error('the plugin type was accepted as the core section')
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).message).toContain('testimonials/Testimonials')
      expect((error as AppError).message).toMatch(/isn't allowed/)
    }
  })

  it('repairs a planned section with a placeholder, and leaves a story without it', () => {
    const plan = {
      title: 'Neighbours',
      template: 'standard',
      purpose: 'Share words from people who use the pantry',
      audience: 'Visitors',
      usage: 'standard',
      cta: { kind: 'none' },
      tone: 'neutral',
      sections: [{ type: 'testimonials', purpose: 'Real quotes, with permission' }],
      summary: 'A quotes page.',
    }
    const composed = composePageFromPlan(pagePlanSchema.parse(plan))
    const section = composed.blocks.find((entry) => entry.type === 'Testimonials')
    expect(section).toBeTruthy()
    expect(registry.validate({ id: 'b_quotes01', type: 'Testimonials', v: 1, props: section!.props }).ok).toBe(true)
    expect(JSON.stringify(section!.props)).toContain(PLACEHOLDER_MARK)
    expect(JSON.stringify(section!.props)).not.toMatch(/Alex Morgan|Sam Lee/)

    const story = composePageFromPlan(pagePlanSchema.parse({ ...plan, template: 'story', usage: 'story' }))
    expect(story.blocks.some((entry) => entry.type === 'Testimonials')).toBe(false)
  })
})
