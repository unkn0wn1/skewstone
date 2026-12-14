import { describe, expect, it } from 'vitest'
import { defaultBrandDoc } from '../shared/brand'
import { SPACE_CSS } from '../shared/theme-css'
import { withLibraryBlockUpdates, type TemplateRules } from '../shared/templates'
import { emptyPageDoc } from '../shared/page'
import { richTextFromParagraphs } from '../shared/richtext'
import { readDoc, requirePage } from '../server/services/pages'
import { renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { IMG } from './helpers'
import { callOperation, code, drain, world, type World } from './agent-helpers'

const REASON = 'The owner asked for a break between these sections.'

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
    media: {
      [IMG.media]: {
        id: IMG.media,
        width: 1280,
        height: 720,
        alt: 'A dog',
        decorative: false,
        status: 'ready',
        kind: 'image',
        mime: 'image/jpeg',
        cropRatios: [],
      },
    },
    mediaComplete: true,
    embeds: {},
    ...overrides,
  }
}

function styleOf(html: string): string {
  return html.match(/<style>([\s\S]*?)<\/style>/)![1]!
}

const call = (w: World, name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any

describe('divider and spacer rendering', () => {
  it('draws a separator and a hidden gap from theme steps, and leaves other pages alone', async () => {
    const doc = emptyPageDoc('Breaks')
    doc.blocks = [
      { id: 'b_div01', type: 'Divider', v: 1, props: { space: 'large' } },
      { id: 'b_gap01', type: 'Spacer', v: 1, props: {} },
    ]
    const rendered = await renderPageHtml({ doc, pageId: 'pg_breaks', versionId: 'ver_1', path: '/breaks', site: site() })
    expect(rendered.html).toContain('<section class="divider sp-l"><div class="wrap"><hr></div></section>')
    expect(rendered.html).toContain('<div class="spacer sp-m" aria-hidden="true"></div>')
    expect(rendered.html).not.toMatch(/<section class="divider[^"]*" aria-hidden/)
    const css = styleOf(rendered.html)
    expect(css).toContain(SPACE_CSS)
    expect(css).toContain('--sk-gap:var(--section-y)')
    expect(css).toContain('--sk-gap:var(--space)')
    expect(css).toContain('--sk-gap:calc(var(--space) * 2)')
    expect(css).toContain('padding-block:var(--sk-gap)')
    expect(css).toContain('height:var(--sk-gap)')
    expect(css).toContain('border-top:1px solid var(--line)')
    expect(css).not.toMatch(/\.spacer\{[^}]*\d+px/)
    expect(css).not.toMatch(/\.sp-[sml]\{[^}]*\d+px/)

    const plain = emptyPageDoc('Plain')
    plain.blocks = [{ id: 'b_text01', type: 'RichText', v: 1, props: { content: richTextFromParagraphs(['Hello']) } }]
    const untouched = await renderPageHtml({ doc: plain, pageId: 'pg_plain', versionId: 'ver_1', path: '/plain', site: site() })
    expect(styleOf(untouched.html)).not.toContain('.divider{')
    expect(untouched.html).not.toContain('class="divider')
    expect(untouched.html).not.toContain('class="spacer')

    const showcase = await renderPageHtml({
      doc,
      pageId: 'pg_breaks',
      versionId: 'ver_1',
      path: '/breaks',
      site: site({ brand: { ...defaultBrandDoc(), theme: 'showcase' } }),
    })
    expect(showcase.html).toContain('<section class="divider sp-l"><div class="wrap"><hr></div></section>')
    expect(showcase.html).toContain('<div class="spacer sp-m" aria-hidden="true"></div>')
    const showcaseCss = styleOf(showcase.html)
    expect(showcaseCss).toContain('var(--section-y)')
    expect(showcaseCss).toMatch(/--section-y:\s*clamp\(48px, 6vw, 72px\)/)
    expect(showcaseCss).not.toMatch(/--section-y:\s*clamp\(60px/)
  })
})

describe('divider and spacer for an agent', () => {
  it('lists them, adds them through the shared op, publishes static HTML, and undoes it', async () => {
    const w = await world()
    const summary = call(w, 'list_components', { detail: 'summary', types: ['Divider', 'Spacer'] })
    expect(summary.components.map((c: { type: string }) => c.type)).toEqual(['Divider', 'Spacer'])
    const divider = summary.components.find((c: { type: string }) => c.type === 'Divider')
    const spacer = summary.components.find((c: { type: string }) => c.type === 'Spacer')
    expect(divider.purpose).toMatch(/horizontal rule/i)
    expect(spacer.purpose).toMatch(/vertical space/i)
    expect(divider.fields).toContain('space')
    expect(spacer.fields).toContain('space')

    const full = call(w, 'list_components', { types: ['Spacer'] })
    const schema = JSON.stringify(full.components[0].props_schema)
    expect(schema).toContain('small')
    expect(schema).toContain('medium')
    expect(schema).toContain('large')
    expect(schema).not.toContain('px')

    const none = { ...w.agent, actor: { ...w.agent.actor, role: 'none' as const, isOperator: false } }
    expect(await code(() => callOperation(w.ctx, none, 'add_component', { path: '/events', type: 'Divider', props: { space: 'small' }, reason: REASON }))).toBe('forbidden')

    const added = call(w, 'add_component', { path: '/events', type: 'Divider', props: { space: 'large' }, reason: REASON })
    expect(added.result.sections_now.some((b: { type: string }) => b.type === 'Divider')).toBe(true)
    const withGap = call(w, 'add_component', { path: '/events', type: 'Spacer', props: {}, change_id: added.change.id, reason: REASON })
    const draft = readDoc(w.ctx, requirePage(w.ctx, w.pageId).draftVersionId!)
    expect(draft.blocks.find((b) => b.type === 'Divider')!.props).toEqual({ space: 'large' })
    expect(draft.blocks.find((b) => b.type === 'Spacer')!.props).toEqual({ space: 'medium' })
    expect(withGap.change.id).toBe(added.change.id)

    const before = draft.blocks.length
    expect(await code(() => call(w, 'add_component', { path: '/events', type: 'Spacer', props: { space: '12px' }, change_id: added.change.id, reason: REASON }))).toBe('validation_failed')
    expect(await code(() => call(w, 'add_component', { path: '/events', type: 'Divider', props: { space: 'medium', height: '40px' }, change_id: added.change.id, reason: REASON }))).toBe('validation_failed')
    expect(readDoc(w.ctx, requirePage(w.ctx, w.pageId).draftVersionId!).blocks).toHaveLength(before)

    call(w, 'publish_change', { change_id: added.change.id, reason: REASON })
    await drain(w)
    const live = readDoc(w.ctx, requirePage(w.ctx, w.pageId).publishedVersionId!)
    const html = await renderPageHtml({
      doc: live,
      pageId: w.pageId,
      versionId: requirePage(w.ctx, w.pageId).publishedVersionId!,
      path: '/events',
      site: site(),
    })
    expect(html.html).toContain('<section class="divider sp-l"><div class="wrap"><hr></div></section>')
    expect(html.html).toContain('<div class="spacer sp-m" aria-hidden="true"></div>')
    expect(styleOf(html.html)).toContain('var(--space)')

    await call(w, 'undo_change', { change_id: added.change.id, reason: REASON })
    await drain(w)
    const restored = readDoc(w.ctx, requirePage(w.ctx, w.pageId).publishedVersionId!)
    expect(restored.blocks.some((b) => b.type === 'Divider' || b.type === 'Spacer')).toBe(false)
  })

  it('adds them to page types that already allowed the previous library, and not to a short list', () => {
    const rules = (label: string, allowedBlocks: string[]): TemplateRules => ({ schemaVersion: 1, label, allowedBlocks, requiredBlocks: [], startingBlocks: [] })
    const broad = withLibraryBlockUpdates(rules('Standard', ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'Stats', 'CardGrid', 'CallToAction', 'FAQ', 'DonationEmbed', 'Embed']))
    expect(broad.allowedBlocks).toEqual(expect.arrayContaining(['Divider', 'Spacer']))
    const story = withLibraryBlockUpdates(rules('Story', ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'CallToAction', 'DonationEmbed']))
    expect(story.allowedBlocks).toEqual(expect.arrayContaining(['Divider', 'Spacer']))
    expect(story.allowedBlocks).not.toContain('StripeDonation')
    const short = withLibraryBlockUpdates(rules('Note', ['RichText']))
    expect(short.allowedBlocks).toEqual(['RichText'])
  })
})
