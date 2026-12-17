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

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../plugins/official/poster')
const image = { media: 'med_00000000000000000000000001', alt: 'The hall set for the night' }

const hooks: TemplateHooks = {
  richtext: () => null,
  image: () => h('img', { alt: 'photo', src: '/media/sample.webp' }),
  link: () => null,
}

function props(layout: 'split' | 'stack') {
  return {
    heading: 'The night market',
    image,
    layout,
    facts: [{ label: 'When', value: 'Fridays' }],
  }
}

describe('poster plugin', () => {
  it('compiles the template and switches split and stack', async () => {
    const packed = packSource(dir)
    const block = packed.manifest.blocks[0]!
    const source = readFileSync(join(dir, block.template), 'utf8')
    expect(source).toContain('class="poster layout-{{layout}}"')
    const compiled = compileObjectSchema(block.props, { path: 'props', mode: 'block' })
    expect(compiled.issues).toEqual([])
    const render = compileTemplate(source, { fields: compiled.fields, computed: block.computed, imageSlots: block.imageSlots })
    async function html(layout: 'split' | 'stack') {
      const vnode = render({
        props: props(layout),
        computed: {},
        settings: {},
        sectionId: 'b_poster',
        blockSlug: 'poster-poster',
      }, hooks)
      return renderToString(createSSRApp(defineComponent({ name: 'Poster', setup: () => () => vnode })))
    }
    const split = await html('split')
    expect(split).toContain('layout-split')
    expect(split).not.toContain('layout-stack')
    const stack = await html('stack')
    expect(stack).toContain('layout-stack')
    expect(stack).not.toContain('layout-split')
  })

  it('rejects four facts and defaults layout to split', () => {
    const packed = packSource(dir)
    const compiled = compileObjectSchema(packed.manifest.blocks[0]!.props, { path: 'props', mode: 'block' })
    expect(compiled.schema).toBeTruthy()
    const four = compiled.schema!.safeParse({
      heading: 'The night market',
      image,
      facts: [
        { label: 'A', value: '1' },
        { label: 'B', value: '2' },
        { label: 'C', value: '3' },
        { label: 'D', value: '4' },
      ],
    })
    expect(four.success).toBe(false)
    const omitted = compiled.schema!.safeParse({ heading: 'The night market', image, facts: [{ label: 'When', value: 'Fridays' }] })
    expect(omitted.success).toBe(true)
    if (!omitted.success) return
    expect(omitted.data).toMatchObject({ layout: 'split' })
  })

  it('keeps the CSS under the page cap', () => {
    const css = readFileSync(join(dir, 'poster.css'))
    expect(css.byteLength).toBeLessThan(PLUGIN_CSS_PAGE_MAX_BYTES)
    expect(css.byteLength).toBeLessThan(8 * 1024)
    const text = css.toString('utf8')
    expect(text.includes('@import')).toBe(false)
    expect(text.includes('url(https:')).toBe(false)
    expect(readFileSync(join(dir, 'poster.html'), 'utf8').includes('<script')).toBe(false)
  })

  it('renders the heading when a page adds the section', async () => {
    const packed = packSource(dir)
    const drawn = await testRenderPlugin({ manifest: packed.manifest, files: packed.files })
    expect(drawn.ok).toBe(true)
    if (!drawn.ok) return
    const doc = emptyPageDoc('Poster')
    doc.blocks = [{ id: 'b_poster01', type: 'poster/Poster', v: 1, props: props('stack') }]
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
        pluginBlocks: { 'poster/Poster': drawn.blocks[0]! },
      },
    })
    expect(html.html).toContain('The night market')
  })
})
