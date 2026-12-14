import { describe, expect, it } from 'vitest'
import { fieldsForBlock } from '../app/utils/block-fields'
import { applyPageOps, createPage, undoOp } from '../server/services/pages'
import { renderPageHtml } from '../server/services/render'
import { addToken, callOperation, code, world, type World } from './agent-helpers'
import { setup } from './helpers'
import { ButtonGroup, Hero, Quote, RichText } from '../shared/blocks/library'
import { brandContrastChecks, defaultBrandDoc } from '../shared/brand'
import { contrastRatio } from '../shared/contrast'
import { emptyPageDoc } from '../shared/page'
import { DEFAULT_THEME_TOKENS, THEME_CSS, darkSectionCss, darkSectionPalette } from '../shared/theme-css'
import { SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'

const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site
const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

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
  const pseudos = (bare.match(/:[\w-]+/g) ?? []).length
  const elements = (bare.match(/(^|[\s>+~])[a-z][\w-]*/g) ?? []).length
  return [ids, classes + pseudos, elements]
}

function quoteDoc(background?: 'dark') {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{
    id: 'b_quote',
    type: 'Quote',
    v: 1,
    props: { text: 'They gave him a second chance.', attribution: 'A volunteer', ...(background ? { background } : {}) },
  }]
  return doc
}

describe('dark section background', () => {
  it('accepts dark on a section that takes a background, and refuses it on a hero', () => {
    expect(Quote.props.safeParse({ ...Quote.sample, background: 'dark' }).success).toBe(true)
    expect(RichText.props.safeParse({ ...RichText.sample, background: 'dark' }).success).toBe(true)
    expect(Quote.props.safeParse({ ...Quote.sample, background: 'ink' }).success).toBe(false)
    expect(Hero.props.safeParse({ ...Hero.sample, background: 'dark' }).success).toBe(false)
    expect(fieldsForBlock('Quote').find((field) => field.name === 'background')?.options).toEqual(['card', 'warm', 'dark'])
    expect(fieldsForBlock('Hero').find((field) => field.name === 'background')).toBeUndefined()
  })

  it('swaps the brand colours and keeps the body-text pair', () => {
    const palette = darkSectionPalette(DEFAULT_THEME_TOKENS)
    expect(palette).toEqual({
      ink: '#fffaf3',
      paper: '#1f1b16',
      muted: '#c4bfb9',
      line: '#3d3934',
      surface: '#2e2a25',
      band: '#2e2a25',
    })
    expect(contrastRatio(palette!.ink, palette!.paper)).toBeCloseTo(contrastRatio(DEFAULT_THEME_TOKENS.ink, DEFAULT_THEME_TOKENS.paper), 5)
    const css = darkSectionCss(DEFAULT_THEME_TOKENS)
    expect(css).toContain('--ink:#fffaf3;--paper:#1f1b16')
    expect(css).toContain(':where(.bg-dark) a{color:inherit}')
    expect(css).toContain(':where(.bg-dark) .btn{background:var(--accent);color:var(--accent-ink)}')
    expect(css).not.toContain('.btn-secondary')
    expect(css).not.toContain('@keyframes')
    expect(css).not.toMatch(/:where\([^)]*,/)
    expect(THEME_CSS).not.toContain('.bg-dark')
    for (const line of css.split('\n')) {
      const open = line.indexOf('{')
      if (open < 0) continue
      const [a, b, c] = specificity(line.slice(0, open).trim())
      expect(a).toBe(0)
      expect(b).toBeLessThanOrEqual(1)
      expect(c).toBeLessThanOrEqual(1)
    }
    const short = { ...DEFAULT_THEME_TOKENS, ink: '#111', paper: '#eee' }
    expect(darkSectionCss(short)).toContain('--ink:#eeeeee;--paper:#111111')
    expect(Buffer.byteLength(darkSectionCss(short), 'utf8')).toBe(Buffer.byteLength(css, 'utf8'))
    expect(darkSectionCss(null)).toBe('')
    expect(darkSectionCss({ ...DEFAULT_THEME_TOKENS, ink: 'ink' })).toBe('')
  })

  it('emits the sheet only when a section uses dark, after the theme layer', async () => {
    const plain = await renderPageHtml({ ...SECTION_RENDER, doc: quoteDoc(), site })
    expect(plain.html).toContain('class="section"')
    expect(plain.html).not.toContain('bg-dark')
    expect(styleOf(plain.html)).not.toContain('.bg-dark{')

    const dark = await renderPageHtml({ ...SECTION_RENDER, doc: quoteDoc('dark'), site })
    expect(dark.html).toContain('class="section bg-dark"')
    const sheet = darkSectionCss(DEFAULT_THEME_TOKENS)
    expect(styleOf(dark.html)).toContain(sheet.trim())

    const doc = emptyPageDoc('Sections')
    doc.blocks = [
      { id: 'b_cards', type: 'CardGrid', v: 1, props: { heading: 'Services', layout: 'plain', cards: [{ title: 'Adopt', text: 'A home.' }] } },
      quoteDoc('dark').blocks[0]!,
    ]
    const brand = {
      ...defaultBrandDoc(),
      tokens: { ...DEFAULT_THEME_TOKENS, ink: '#112233', paper: '#fefefe' },
      customCss: '.zz-site{color:red}',
    }
    const mixed = await renderPageHtml({ ...SECTION_RENDER, doc, site: { ...site, brand } })
    const style = styleOf(mixed.html)
    const cardsAt = style.indexOf('.cards-plain')
    const darkAt = style.indexOf('.bg-dark{')
    const siteAt = style.indexOf('.zz-site')
    expect(cardsAt).toBeGreaterThan(-1)
    expect(darkAt).toBeGreaterThan(cardsAt)
    expect(siteAt).toBeGreaterThan(darkAt)
    expect(style).toContain('--paper:#112233')
    expect(style).toContain('--ink:#fefefe')

    const buttons = emptyPageDoc('Sections')
    buttons.blocks = [{
      id: 'b_buttons',
      type: 'ButtonGroup',
      v: 1,
      props: {
        ...ButtonGroup.sample,
        background: 'dark',
      },
    }]
    const row = await renderPageHtml({ ...SECTION_RENDER, doc: buttons, site })
    expect(row.html).toContain('bg-dark')
    expect(row.html).toContain('class="btn"')
    expect(row.html).toContain('btn-secondary')
    expect(styleOf(row.html)).not.toContain('.btn-secondary{background:var(--accent)')
  })

  it('warns on muted text on a dark section without blocking the brand', () => {
    const doc = defaultBrandDoc()
    expect(brandContrastChecks(doc).warnings).toEqual([])
    const pageOnly = brandContrastChecks({ ...doc, tokens: { ...doc.tokens, muted: '#8a8074' } })
    expect(pageOnly.warnings.map((issue) => issue.message).join('\n')).toMatch(/Muted text on the page background/)
    expect(pageOnly.warnings.map((issue) => issue.message).join('\n')).not.toMatch(/dark section/)
    expect(pageOnly.blocking).toEqual([])
    const both = brandContrastChecks({ ...doc, tokens: { ...doc.tokens, muted: '#d4cdc2' } })
    const messages = both.warnings.filter((issue) => issue.path === 'tokens.muted').map((issue) => issue.message)
    expect(messages.some((message) => message.startsWith('Muted text on the page background'))).toBe(true)
    expect(messages.some((message) => message.startsWith('Muted text on a dark section'))).toBe(true)
    expect(both.blocking).toEqual([])
  })

  it('undoes a dark background on the draft', () => {
    const { ctx, editor } = setup()
    const { page } = createPage(ctx, editor, { title: 'Appeal', template: 'standard' })
    const added = applyPageOps(ctx, editor, page.id, 0, [{
      op: 'add_block',
      block: { type: 'Quote', props: { text: 'They gave him a second chance.', attribution: 'A volunteer' } },
    }])
    const id = added.doc.blocks[0]!.id
    expect(added.doc.blocks[0]!.props.background).toBeUndefined()
    const edited = applyPageOps(ctx, editor, page.id, added.revision, [{
      op: 'update_props',
      blockId: id,
      props: { background: 'dark' },
    }])
    expect(edited.doc.blocks[0]!.props.background).toBe('dark')
    const undone = undoOp(ctx, editor, page.id, edited.opIds[0]!)
    expect(undone.doc.blocks[0]!.props.background).toBeUndefined()
  })
})

describe('dark section background for an agent', () => {
  it('uses the same draft op as the editor, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'edit_component' })
    expect(described.undo).toEqual({ kind: 'draft' })
    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'Quote',
      props: { text: 'They gave him a second chance.', attribution: 'A volunteer' },
      reason: 'The owner asked for a quote.',
    }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Quote').block_id
    expect(await code(() => call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { background: 'ink' },
      reason: 'Ink is not a background.',
    }, publisher.agent))).toBe('validation_failed')
    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { background: 'dark' },
      reason: 'The owner asked for a dark section.',
    }, publisher.agent)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Quote')
    expect(draft.props.background).toBe('dark')
    call(w, 'discard_change', { change_id: edited.change.id }, publisher.agent)
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Quote')
    expect(restored.props.background).toBeUndefined()
  })
})
