import { describe, expect, it } from 'vitest'
import { fieldsForBlock, visibleFieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { Gallery, SAMPLE_MEDIA_ID } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { GALLERY_LAYOUT_CSS_MAX_BYTES } from '../shared/css/limits'
import { emptyPageDoc } from '../shared/page'
import { composePageFromPlan, resolveBlockType } from '../shared/page-compose'
import { pagePlanSchema } from '../shared/page-brief'
import { GALLERY_LAYOUT_CSS, SK_PRIMITIVES_CSS } from '../shared/theme-css'
import { GALLERY_LAYOUT_CASES, SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

const GRID = '(min-width: 1160px) 364px, (min-width: 1024px) 33vw, (min-width: 700px) 50vw, 100vw'
const LEAD = '(min-width: 1160px) 744px, (min-width: 1024px) 66vw, (min-width: 700px) calc(100vw - 2.5rem), 100vw'

const images = [
  { media: SAMPLE_MEDIA_ID, alt: 'A dog resting after treatment' },
  { media: SAMPLE_MEDIA_ID, alt: 'A puppy in a blanket' },
]

function galleryDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_gallery', type: 'Gallery', v: 1, props }]
  return doc
}

function styleOf(html: string): string {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (style === undefined) throw new Error('missing style tag')
  return style
}

function galleryMarkup(html: string): string {
  const start = html.indexOf('<div class="gallery')
  const end = html.indexOf('</div>', start)
  return html.slice(start, end)
}

function pictures(html: string): string[] {
  return galleryMarkup(html).split('<picture').slice(1)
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

function croppedSite() {
  const entry = site.media[SAMPLE_MEDIA_ID]
  if (!entry) throw new Error('missing sample media')
  return { ...site, media: { ...site.media, [SAMPLE_MEDIA_ID]: { ...entry, cropRatios: ['1:1'] } } }
}

describe('gallery layouts', () => {
  it('keeps grid as the default and rejects an unknown layout', () => {
    const grid = registry.validate({ id: 'b_test1', type: 'Gallery', v: 1, props: { images } })
    expect(grid.ok).toBe(true)
    if (grid.ok) expect(grid.props.layout).toBe('grid')
    expect(registry.validate({ id: 'b_test1', type: 'Gallery', v: 1, props: { layout: 'mosaic', images } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'Gallery', v: 1, props: { layout: 'columns', images } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'Gallery', v: 1, props: { layout: 'masonry', images } }).ok).toBe(false)

    const fields = fieldsForBlock('Gallery')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'layout', 'images', 'background'])
    expect(fields.find((field) => field.name === 'layout')?.label).toBe('Layout')
    expect(visibleFieldsForBlock('Gallery', {}).find((field) => field.name === 'layout')?.options).toEqual(['grid', 'mosaic', 'columns'])
    expect(Gallery.ai?.fields).toContain('mosaic')
    expect(Gallery.ai?.fields).toContain('columns')
    expect(Gallery.ai?.avoidWhen).toContain('same layout')
  })

  it('renders omitted props the same as grid, with no new sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: galleryDoc(Gallery.sample as Record<string, unknown>), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: galleryDoc({ ...(Gallery.sample as Record<string, unknown>), layout: 'grid' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    const style = styleOf(omitted.html)
    expect(style).not.toContain(GALLERY_LAYOUT_CSS.trim())
    expect(style).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(omitted.html).toContain('<div class="gallery">')
    expect(omitted.html).not.toContain('gallery-open')
    expect(omitted.html).not.toContain('gallery-mosaic')
    expect(omitted.html).not.toContain('gallery-columns')
    expect(omitted.html).not.toContain('sk-r1')
    expect(omitted.html).not.toMatch(/<script src=/)
  })

  it('crops mosaic square and leaves columns at their own shape', async () => {
    const cropped = croppedSite()
    const mosaic = await renderPageHtml({ ...SECTION_RENDER, doc: galleryDoc({ heading: 'This month', layout: 'mosaic', images }), site: cropped })
    expect(mosaic.html).toContain('class="gallery gallery-open gallery-mosaic"')
    expect(styleOf(mosaic.html)).toContain(GALLERY_LAYOUT_CSS.trim())
    expect(styleOf(mosaic.html)).toContain(SK_PRIMITIVES_CSS.trim())
    const mosaicPics = pictures(mosaic.html)
    expect(mosaicPics).toHaveLength(2)
    for (const picture of mosaicPics) {
      expect(picture).toContain('class="sk-r1"')
      expect(picture).toContain('-1x1-')
      expect(picture).toContain('width="800"')
      expect(picture).toContain('height="800"')
    }
    expect(mosaicPics[0]).toContain(`sizes="${LEAD}"`)
    expect(mosaicPics[1]).toContain(`sizes="${GRID}"`)

    const columns = await renderPageHtml({ ...SECTION_RENDER, doc: galleryDoc({ heading: 'This month', layout: 'columns', images }), site: cropped })
    expect(columns.html).toContain('class="gallery gallery-open gallery-columns"')
    expect(styleOf(columns.html)).toContain(GALLERY_LAYOUT_CSS.trim())
    expect(styleOf(columns.html)).not.toContain(SK_PRIMITIVES_CSS.trim())
    const columnPics = pictures(columns.html)
    expect(columnPics).toHaveLength(2)
    for (const picture of columnPics) {
      expect(picture).not.toContain('sk-r1')
      expect(picture).not.toContain('-1x1-')
      expect(picture).toContain(`/media/${SAMPLE_MEDIA_ID}-`)
      expect(picture).toContain('width="1280"')
      expect(picture).toContain('height="720"')
      expect(picture).toContain(`sizes="${GRID}"`)
    }
  })

  it('keeps the sheet inside the specificity cap', () => {
    expect(Buffer.byteLength(GALLERY_LAYOUT_CSS)).toBe(GALLERY_LAYOUT_CSS_MAX_BYTES)
    expect(GALLERY_LAYOUT_CSS_MAX_BYTES).toBe(323)
    expect(GALLERY_LAYOUT_CSS).not.toMatch(/:where\([^)]*,/)
    expect(GALLERY_LAYOUT_CSS).not.toContain('@keyframes')
    expect(GALLERY_LAYOUT_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(GALLERY_LAYOUT_CSS.match(/grid-column:span/g)).toHaveLength(1)
    expect(GALLERY_LAYOUT_CSS.match(/@media/g)).toHaveLength(1)
    assertCap(GALLERY_LAYOUT_CSS)
    expect(GALLERY_LAYOUT_CSS).toContain('.gallery-open{--gallery-span:1}')
    expect(GALLERY_LAYOUT_CSS).toContain('.gallery-mosaic{--gallery-span:2}')
    expect(GALLERY_LAYOUT_CSS).toContain(':where(.gallery-open) > :first-child')
    expect(GALLERY_LAYOUT_CSS).toContain('.gallery-columns picture{display:block;aspect-ratio:auto}')
    expect(GALLERY_LAYOUT_CSS).toContain('.gallery-columns img{width:100%;height:auto;object-fit:fill}')
  })

  it('lets site CSS follow the gallery sheet, after the theme layer', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), theme: 'showcase' as const, customCss: '.gallery{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const rendered = await renderPageHtml({
      ...SECTION_RENDER,
      doc: galleryDoc({ heading: 'This month', layout: 'mosaic', images }),
      site: branded,
    })
    const style = styleOf(rendered.html)
    const sheet = style.indexOf(GALLERY_LAYOUT_CSS.trim())
    const theme = style.indexOf('.gallery picture')
    expect(theme).toBeGreaterThan(-1)
    expect(sheet).toBeGreaterThan(theme)
    expect(style.indexOf('.gallery{color:var(--ink)}')).toBeGreaterThan(sheet)
    expect(rendered.html).toContain('data-glass="lens"')
    expect(rendered.html).toContain('class="gallery gallery-open gallery-mosaic"')
  })

  it('keeps a planned mosaic, and repairs a layout that is not one', () => {
    expect(resolveBlockType('gallery')).toBe('Gallery')
    const plan = {
      title: 'The photos',
      template: 'standard',
      purpose: 'Show the photos',
      audience: 'Visitors',
      usage: 'standard',
      cta: { kind: 'none' },
      tone: 'neutral',
      summary: 'A gallery page.',
    }
    const kept = composePageFromPlan(pagePlanSchema.parse({
      ...plan,
      sections: [{ type: 'gallery', purpose: 'The shelf', props: { heading: 'The shelf', layout: 'mosaic', images } }],
    }))
    const mosaic = kept.blocks.find((block) => block.type === 'Gallery')
    expect(mosaic?.props.layout).toBe('mosaic')
    expect(kept.repairedCount).toBe(0)

    const repaired = composePageFromPlan(pagePlanSchema.parse({
      ...plan,
      sections: [{ type: 'gallery', purpose: 'The shelf', props: { heading: 'The shelf', layout: 'masonry', images } }],
    }))
    const fallback = repaired.blocks.find((block) => block.type === 'Gallery')
    expect(repaired.repairedCount).toBeGreaterThan(0)
    expect(registry.validate({ id: 'b_gallery', type: 'Gallery', v: 1, props: fallback!.props }).ok).toBe(true)
    expect(fallback?.props.layout).toBe('grid')
  })

  it('matches a golden for every layout', () => {
    expect(GALLERY_LAYOUT_CASES.map((entry) => entry.name)).toEqual(['gallery-grid', 'gallery-mosaic', 'gallery-columns'])
  })

  it('undoes a layout change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'Gallery', props: { heading: 'This month', images } },
    }])
    expect(added.doc.blocks[0]!.props.layout).toBe('grid')
    const id = added.doc.blocks[0]!.id
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { layout: 'columns' },
    }])
    expect(edited.doc.blocks[0]!.props.layout).toBe('columns')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.layout).toBe('grid')
  })
})

describe('gallery layouts for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['Gallery'] })
    expect(listed.components[0].fields_guidance).toContain('layout is grid')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'Gallery',
      props: { heading: 'This month', images },
      reason: 'The owner asked for the rescue photos.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Gallery').block_id

    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'masonry' },
      reason: 'Try a layout that does not exist.',
    }, publisher.agent))).toBe('validation_failed')

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { layout: 'mosaic' },
      reason: 'The owner asked for a larger first photo.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Gallery')
    expect(draft.props.layout).toBe('mosaic')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Gallery')
    expect(restored.props.layout).toBe('grid')
  })
})
