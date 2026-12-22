import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import { renderPageHtml } from '../../server/services/render'
import { testRenderPlugin } from '../../server/services/plugins/render-check'
import { PLUGIN_CSS_PAGE_MAX_BYTES } from '../../shared/css/limits'
import { emptyPageDoc } from '../../shared/page'
import { packSource } from '../../shared/plugins/repo'
import { compileObjectSchema } from '../../shared/plugins/schema-subset'
import { compileTemplate, type TemplateHooks } from '../../shared/plugins/template'

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../plugins/official/carousel')
const image = { media: 'med_00000000000000000000000001', alt: 'A volunteer sitting with a rescued dog' }

const hooks: TemplateHooks = {
  richtext: () => null,
  image: () => h('img', { alt: 'photo', src: '/media/sample.webp' }),
  link: (value, plain) => {
    const item = value as { label?: string; href?: string }
    return h('a', { class: plain ? undefined : 'btn', href: item.href }, item.label)
  },
}

function slide(heading: string) {
  return {
    image,
    title: heading,
    text: 'A short line about this slide.',
    link: { label: 'Read more', href: '/stories/one' },
  }
}

function props(style: 'card' | 'photo', visible: '1' | '2' | '3' | '4' = '3') {
  return {
    heading: 'Recent stories',
    more: { label: 'See all stories', href: '/stories' },
    visible,
    style,
    slides: [slide('A quiet afternoon'), slide('Warm and safe'), slide('Out in the yard')],
  }
}

describe('carousel plugin', () => {
  it('compiles the template and switches card, photo and visible counts', async () => {
    const packed = packSource(dir)
    const block = packed.manifest.blocks[0]!
    const source = readFileSync(join(dir, block.template), 'utf8')
    expect(source).toContain('class="carousel-wrap style-{{style}} vis-{{visible}}"')
    expect(source).toContain('role="region"')
    expect(source).toContain('aria-label="{{heading}}"')
    expect(source).toContain('aria-label="Slides"')
    expect(source.includes('<script')).toBe(false)
    const compiled = compileObjectSchema(block.props, { path: 'props', mode: 'block' })
    expect(compiled.issues).toEqual([])
    const render = compileTemplate(source, { fields: compiled.fields, computed: block.computed, imageSlots: block.imageSlots })
    async function html(style: 'card' | 'photo', visible: '1' | '2' | '3' | '4' = '3') {
      const vnode = render({
        props: props(style, visible),
        computed: {},
        settings: {},
        sectionId: 'b_carousel',
        blockSlug: 'carousel-carousel',
      }, hooks)
      return renderToString(createSSRApp(defineComponent({ name: 'Carousel', setup: () => () => vnode })))
    }
    const card = await html('card', '3')
    expect(card).toContain('carousel-wrap style-card vis-3')
    expect(card).toContain('carousel-stage')
    expect(card).toContain('Recent stories')
    expect(card).toContain('See all stories')
    expect(card).toContain('<li>')
    expect(card).toContain('aria-label="Recent stories"')
    expect(card).not.toContain('style-photo')
    const photo = await html('photo', '1')
    expect(photo).toContain('carousel-wrap style-photo vis-1')
    expect(photo).not.toContain('vis-3')
  })

  it('rejects thirteen slides and defaults visible and style', () => {
    const packed = packSource(dir)
    const compiled = compileObjectSchema(packed.manifest.blocks[0]!.props, { path: 'props', mode: 'block' })
    expect(compiled.schema).toBeTruthy()
    const thirteen = compiled.schema!.safeParse({
      slides: Array.from({ length: 13 }, (_, i) => slide(`Slide ${i + 1}`)),
    })
    expect(thirteen.success).toBe(false)
    const omitted = compiled.schema!.safeParse({ slides: [slide('One'), slide('Two')] })
    expect(omitted.success).toBe(true)
    if (!omitted.success) return
    expect(omitted.data).toMatchObject({ visible: '3', style: 'card' })
    expect(packed.manifest.scripts).toEqual([])
    expect(packed.manifest.version).toBe('1.0.1')
  })

  it('keeps the CSS under the page cap and on the breakpoint scale', () => {
    const css = readFileSync(join(dir, 'carousel.css'))
    expect(css.byteLength).toBeLessThan(PLUGIN_CSS_PAGE_MAX_BYTES)
    const text = css.toString('utf8')
    expect(text.includes('@import')).toBe(false)
    expect(text.includes('url(https:')).toBe(false)
    expect(text).toContain('@media (min-width: 700px)')
    expect(text).toContain('@media (min-width: 1024px)')
    expect(text).toContain('@media (min-width: 1200px)')
    expect(text).toContain('scroll-snap-type: x mandatory')
    expect(text).toContain('::scroll-button(inline-start)')
    expect(text).toContain('::scroll-marker-group')
    expect(text).toContain('@supports selector(::scroll-marker)')
    expect(text).toContain('.carousel-stage { position: relative; }')
    expect(text).toContain('li:first-child img { anchor-name: --carousel-photo; }')
    expect(text).toContain('width: 24px')
    expect(text).toContain('width: 44px')
    expect(text).toContain('flex-wrap: nowrap')
    expect(text).toContain('visibility: hidden')
    expect(readFileSync(join(dir, 'carousel.html'), 'utf8').includes('<script')).toBe(false)
  })

  it('renders the heading when a page adds the section', async () => {
    const packed = packSource(dir)
    const drawn = await testRenderPlugin({ manifest: packed.manifest, files: packed.files })
    expect(drawn.ok).toBe(true)
    if (!drawn.ok) return
    const doc = emptyPageDoc('Carousel')
    doc.blocks = [{ id: 'b_carousel1', type: 'carousel/Carousel', v: 1, props: props('card') }]
    const html = await renderPageHtml({
      doc,
      pageId: 'pg_plugincheck',
      versionId: 'ver_plugincheck',
      path: '/plugin-check',
      site: {
        name: 'Plugin check',
        origin: 'https://example.org',
        titlePattern: '{page}',
        allowIndexing: false,
        defaultSocialImage: null,
        tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
        header: null,
        footer: null,
        banner: null,
        menus: {},
        pagesById: {},
        media: {},
        embeds: {},
        pluginBlocks: { 'carousel/Carousel': drawn.blocks[0]! },
      },
    })
    expect(html.html).toContain('Recent stories')
    expect(html.html).toContain('A quiet afternoon')
    expect(html.html).toContain('aria-label="Recent stories"')
    expect(html.html).not.toContain('<script src="/plugins/carousel')
  })
})
