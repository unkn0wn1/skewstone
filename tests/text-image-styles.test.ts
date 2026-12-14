import { describe, expect, it } from 'vitest'
import { fieldsForBlock, visibleFieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { TextAndImage } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { emptyPageDoc } from '../shared/page'
import { SK_PRIMITIVES_CSS, TEXT_IMAGE_STYLE_CSS } from '../shared/theme-css'
import { SECTION_CASES, SECTION_RENDER, TEXT_IMAGE_STYLE_CASES } from './fixtures/sections-default/cases'

const registry = createDefaultRegistry()
const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any
const sample = TextAndImage.sample as Record<string, unknown>

function textImageDoc(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id: 'b_textimage', type: 'TextAndImage', v: 1, props }]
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

describe('text and image styles', () => {
  it('keeps contained as the default and rejects an unknown style', () => {
    const contained = registry.validate({ id: 'b_test1', type: 'TextAndImage', v: 1, props: sample })
    expect(contained.ok).toBe(true)
    if (contained.ok) expect(contained.props.style).toBe('contained')
    expect(registry.validate({ id: 'b_test1', type: 'TextAndImage', v: 1, props: { ...sample, style: 'bleed' } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'TextAndImage', v: 1, props: { ...sample, style: 'overlap' } }).ok).toBe(true)
    expect(registry.validate({ id: 'b_test1', type: 'TextAndImage', v: 1, props: { ...sample, style: 'banner' } }).ok).toBe(false)

    const fields = fieldsForBlock('TextAndImage')
    expect(fields.map((field) => field.name)).toEqual(['heading', 'content', 'image', 'layout', 'style', 'background'])
    expect(fields.find((field) => field.name === 'style')?.label).toBe('Style')
    expect(visibleFieldsForBlock('TextAndImage', {}).find((field) => field.name === 'style')?.options).toEqual(['contained', 'bleed', 'overlap'])
    expect(TextAndImage.ai?.fields).toContain('bleed')
    expect(TextAndImage.ai?.fields).toContain('overlap')
    expect(TextAndImage.ai?.avoidWhen).toContain('same style')
  })

  it('renders omitted props the same as contained, with no new sheet', async () => {
    const omitted = await renderPageHtml({ ...SECTION_RENDER, doc: textImageDoc(sample), site })
    const explicit = await renderPageHtml({
      ...SECTION_RENDER,
      doc: textImageDoc({ ...sample, style: 'contained' }),
      site,
    })
    expect(explicit.html).toBe(omitted.html)
    const style = styleOf(omitted.html)
    expect(style).not.toContain(TEXT_IMAGE_STYLE_CSS.trim())
    expect(style).not.toContain(SK_PRIMITIVES_CSS.trim())
    expect(omitted.html).toContain('<div class="split">')
    expect(omitted.html).toContain('<div class="split-copy prose">')
    expect(omitted.html).not.toContain('split-open')
    expect(omitted.html).not.toContain('split-bleed')
    expect(omitted.html).not.toContain('split-overlap')
    expect(omitted.html).not.toContain('sk-fill')
    expect(omitted.html).toContain('sizes="(min-width: 1160px) 560px, (min-width: 700px) 50vw, 100vw"')
    expect(omitted.html).not.toMatch(/<script src=/)
  })

  it('draws bleed and overlap, and keeps the photo inside the split', async () => {
    const bleed = await renderPageHtml({ ...SECTION_RENDER, doc: textImageDoc({ ...sample, style: 'bleed', background: 'warm' }), site })
    expect(bleed.html).toContain('class="section bg-warm split-open split-bleed"')
    expect(bleed.html).toContain('<div class="split">')
    expect(bleed.html).toContain('<div class="split-copy prose">')
    expect(bleed.html).not.toContain('sk-fill')
    expect(bleed.html).toContain('sizes="(min-width: 700px) 50vw, 100vw"')
    expect(styleOf(bleed.html)).toContain(TEXT_IMAGE_STYLE_CSS.trim())
    expect(styleOf(bleed.html)).not.toContain(SK_PRIMITIVES_CSS.trim())

    const overlap = await renderPageHtml({ ...SECTION_RENDER, doc: textImageDoc({ ...sample, style: 'overlap' }), site })
    expect(overlap.html).toContain('class="section split-open split-overlap"')
    expect(overlap.html).toContain('<div class="split-copy prose sk-fill">')
    expect(overlap.html).toContain('sizes="(min-width: 1160px) 560px, (min-width: 700px) 50vw, 100vw"')
    expect(styleOf(overlap.html)).toContain(TEXT_IMAGE_STYLE_CSS.trim())
    expect(styleOf(overlap.html)).toContain(SK_PRIMITIVES_CSS.trim())

    const left = await renderPageHtml({ ...SECTION_RENDER, doc: textImageDoc({ ...sample, style: 'bleed', layout: 'image-left' }), site })
    expect(left.html).toContain('class="section split-open split-bleed"')
    expect(left.html).toContain('<div class="split split-image-left">')
    const picture = left.html.indexOf('<picture')
    const copy = left.html.indexOf('split-copy')
    expect(copy).toBeGreaterThan(-1)
    expect(picture).toBeGreaterThan(copy)

    const dark = await renderPageHtml({ ...SECTION_RENDER, doc: textImageDoc({ ...sample, style: 'overlap', background: 'dark' }), site })
    expect(dark.html).toContain('class="section bg-dark split-open split-overlap"')
    expect(dark.html).toContain('sk-fill')
    expect(styleOf(dark.html)).toContain('.bg-dark{')
  })

  it('keeps the sheet inside the specificity cap, with one pull for both styles', () => {
    expect(TEXT_IMAGE_STYLE_CSS).not.toMatch(/:where\([^)]*,/)
    expect(TEXT_IMAGE_STYLE_CSS).not.toContain('@keyframes')
    expect(TEXT_IMAGE_STYLE_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(TEXT_IMAGE_STYLE_CSS).not.toMatch(/(^|[{;])order:/)
    expect(TEXT_IMAGE_STYLE_CSS).not.toContain('grid-template-columns')
    expect(TEXT_IMAGE_STYLE_CSS).not.toContain('background:var(--surface)')
    assertCap(TEXT_IMAGE_STYLE_CSS)
    expect(TEXT_IMAGE_STYLE_CSS).toContain('.split-open{--split-pull:max(var(--space),calc((100vw - var(--max)) / 2));--split-radius:0}')
    expect(TEXT_IMAGE_STYLE_CSS).toContain('.split-bleed{overflow-x:clip}')
    expect(TEXT_IMAGE_STYLE_CSS).toContain('.split-overlap{--split-pull:0px;--split-radius:var(--radius-media);--split-card:clamp(4rem,12vw,8rem)}')
    expect(TEXT_IMAGE_STYLE_CSS).toContain(':where(.split-overlap) .split-copy{position:relative;z-index:1;color:var(--ink)')
    expect(TEXT_IMAGE_STYLE_CSS.match(/@media/g)).toHaveLength(2)
    const pictureRules = TEXT_IMAGE_STYLE_CSS.split('\n').filter((line) => line.includes('picture{'))
    expect(pictureRules.every((line) => line.includes(':where(.split-open)') || line.includes(':where(.split-overlap)'))).toBe(true)
    expect(pictureRules.some((line) => line.includes('.split-bleed'))).toBe(false)
  })

  it('lets site CSS follow the text and image sheet, after the theme layer', async () => {
    const branded = {
      ...site,
      brand: { ...defaultBrandDoc(), theme: 'showcase' as const, customCss: '.split{color:var(--ink)}' },
      glass: { enabled: true, types: {} },
    }
    const rendered = await renderPageHtml({
      ...SECTION_RENDER,
      doc: textImageDoc({ ...sample, style: 'bleed' }),
      site: branded,
    })
    const style = styleOf(rendered.html)
    const sheet = style.indexOf(TEXT_IMAGE_STYLE_CSS.trim())
    const theme = style.indexOf('.split picture::before')
    expect(theme).toBeGreaterThan(-1)
    expect(sheet).toBeGreaterThan(theme)
    expect(style.indexOf('.split{color:var(--ink)}')).toBeGreaterThan(sheet)
    expect(rendered.html).toContain('data-glass="lens"')
    expect(rendered.html).toContain('<div class="split">')
  })

  it('uses the same markup shape on the default theme and the showcase theme', async () => {
    const props = { ...sample, style: 'overlap' as const }
    const def = await renderPageHtml({ ...SECTION_RENDER, doc: textImageDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'default' } } })
    const show = await renderPageHtml({ ...SECTION_RENDER, doc: textImageDoc(props), site: { ...site, brand: { ...defaultBrandDoc(), theme: 'showcase' } } })
    const slice = (html: string) => html.slice(html.indexOf('<section class="section split-open split-overlap"'), html.indexOf('</section>'))
    expect(slice(show.html)).toBe(slice(def.html))
  })

  it('matches a golden for every style', () => {
    expect(TEXT_IMAGE_STYLE_CASES.map((entry) => entry.name)).toEqual(['text-image-contained', 'text-image-bleed', 'text-image-overlap'])
  })

  it('undoes a style change on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'TextAndImage', props: sample },
    }])
    expect(added.doc.blocks[0]!.props.style).toBe('contained')
    const id = added.doc.blocks[0]!.id
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { style: 'bleed' },
    }])
    expect(edited.doc.blocks[0]!.props.style).toBe('bleed')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.style).toBe('contained')
  })
})

describe('text and image styles for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const listed = call(w, 'list_components', { types: ['TextAndImage'] })
    expect(listed.components[0].fields_guidance).toContain('style is contained')
    expect(listed.components[0].use_when).toContain('bleed runs it to the screen edge')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'TextAndImage',
      props: sample,
      reason: 'The owner asked for the studio photo beside the story.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'TextAndImage').block_id

    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { style: 'banner' },
      reason: 'Try a style that does not exist.',
    }, publisher.agent))).toBe('validation_failed')

    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { style: 'overlap' },
      reason: 'The owner asked for the copy on a card over the photo.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'TextAndImage')
    expect(draft.props.style).toBe('overlap')

    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'TextAndImage')
    expect(restored.props.style).toBe('contained')
  })
})
