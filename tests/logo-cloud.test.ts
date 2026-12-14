import { describe, expect, it } from 'vitest'
import { fieldsForBlock, imageSlotFor } from '../app/utils/block-fields'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../server/services/render'
import { findLinks } from '../shared/agent/content'
import { defaultBrandDoc } from '../shared/brand'
import { LogoCloud, SAMPLE_MEDIA_ID } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { composePageFromPlan } from '../shared/page-compose'
import { emptyPageDoc } from '../shared/page'
import { PLACEHOLDER_MARK, pagePlanSchema } from '../shared/page-brief'
import { addToken, callOperation, code, world, type World } from './agent-helpers'

const registry = createDefaultRegistry()
const PARTNER = 'https://example.org/harbour'
const SIZES = '(min-width: 1160px) 364px, (min-width: 1024px) 33vw, (min-width: 700px) 50vw, 100vw'

const logo = (alt: string, href?: string) => ({ logo: { media: SAMPLE_MEDIA_ID, alt }, ...(href ? { href } : {}) })

function logos(count: number) {
  return Array.from({ length: count }, (_, i) => logo(`Partner ${i + 1}`))
}

function block(props: Record<string, unknown>) {
  return { id: 'b_logos01', type: 'LogoCloud', v: 1, props }
}

function media(overrides: Partial<MediaCatalogEntry> = {}): MediaCatalogEntry {
  return {
    id: SAMPLE_MEDIA_ID,
    width: 640,
    height: 200,
    alt: null,
    decorative: false,
    status: 'ready',
    kind: 'image',
    mime: 'image/jpeg',
    cropRatios: [],
    ...overrides,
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

function page(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Partners')
  doc.blocks = [block(props)]
  return doc
}

const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

describe('logo cloud validation', () => {
  it('accepts logos with alt text and an optional link, and refuses a logo with no name', () => {
    expect(registry.validate(block(LogoCloud.sample as Record<string, unknown>)).ok).toBe(true)
    const linked = registry.validate(block({ logos: [logo('Northwind Rescue'), logo('Harbour Animal Hospital', PARTNER)] }))
    expect(linked.ok).toBe(true)

    const missing = registry.validate(block({ logos: [logo('Northwind Rescue'), { logo: { media: SAMPLE_MEDIA_ID } }] }))
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.issues.some((issue) => issue.path.endsWith('alt'))).toBe(true)

    const blank = registry.validate(block({ logos: [logo('Northwind Rescue'), logo('  ')] }))
    expect(blank.ok).toBe(false)
    if (!blank.ok) expect(blank.issues.some((issue) => issue.path.endsWith('alt') && /alt text/i.test(issue.message))).toBe(true)

    const invented = registry.validate(block({ logos: [logo('Northwind Rescue'), { logo: { media: SAMPLE_MEDIA_ID, alt: 'A seal', decorative: true } }] }))
    expect(invented.ok).toBe(false)

    expect(registry.validate(block({ logos: [logo('Only one')] })).ok).toBe(false)
    expect(registry.validate(block({ logos: logos(17) })).ok).toBe(false)
    expect(registry.validate(block({ logos: [logo('Northwind Rescue'), logo('Harbour Animal Hospital', 'javascript:alert(1)')] })).ok).toBe(false)
    expect(registry.validate(block({ logos: [logo('Northwind Rescue', '/partners'), logo('Harbour Animal Hospital', 'mailto:hello@example.org')] })).ok).toBe(true)
  })

  it('describes the inspector fields and a 2:1 logo slot', () => {
    expect(fieldsForBlock('LogoCloud').find((field) => field.name === 'heading')?.optional).toBe(true)
    const list = fieldsForBlock('LogoCloud').find((field) => field.name === 'logos')
    expect(list?.kind).toBe('list')
    expect(list?.label).toBe('Logos')
    expect(list?.item?.map((field) => field.name)).toEqual(['logo', 'href'])
    expect(list?.item?.find((field) => field.name === 'logo')).toMatchObject({ kind: 'image', label: 'Logo', optional: false })
    expect(list?.item?.find((field) => field.name === 'href')).toMatchObject({ kind: 'text', label: 'Link', optional: true })
    expect(fieldsForBlock('LogoCloud').find((field) => field.name === 'greyscale')).toMatchObject({ kind: 'boolean', label: 'Greyscale', optional: true })
    expect(imageSlotFor('LogoCloud', 'logos.0.logo')).toEqual({ width: 320, height: 160, ratio: '2:1' })
  })
})

describe('logo cloud for an agent', () => {
  it('loads the section schema on request and adds it with the same draft op a person uses', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'add_component' })
    expect(described.callable).toBe(true)
    expect(described.undo).toEqual({ kind: 'draft' })
    expect(JSON.stringify(described.inputSchema)).not.toContain('greyscale')

    const full = call(w, 'list_components', { types: ['LogoCloud'] })
    const component = full.components[0]
    expect(component.type).toBe('LogoCloud')
    expect(component.props_schema.required).toEqual(['logos'])
    const logoSchema = component.props_schema.properties.logos.items.properties.logo
    expect(logoSchema.required).toEqual(['media', 'alt'])
    expect(logoSchema.properties.alt.minLength).toBe(1)
    expect(logoSchema.properties.href).toBeUndefined()
    const summary = call(w, 'list_components', { types: ['LogoCloud'], detail: 'summary' })
    expect(summary.components[0].props_schema).toBeUndefined()
    expect(summary.components[0].fields).toEqual(expect.arrayContaining(['logos*', 'heading', 'greyscale']))
    expect(summary.components[0].fields).not.toContain('greyscale*')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const props = { heading: 'Our partners', greyscale: true, logos: [logo('Northwind Rescue'), logo('Harbour Animal Hospital', PARTNER)] }
    expect(await code(() => call(w, 'add_component', { path: '/events', type: 'LogoCloud', props: { logos: [logo('Northwind Rescue'), { logo: { media: SAMPLE_MEDIA_ID } }] }, reason: 'A logo with no name.' }, publisher.agent))).toBe('validation_failed')
    expect(call(w, 'get_page', { path: '/events' }).sections.map((section: { type: string }) => section.type)).not.toContain('LogoCloud')

    const added = call(w, 'add_component', { path: '/events', type: 'LogoCloud', props, reason: 'The owner asked for partner logos.' }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    expect(added.result.sections_now.some((section: { type: string }) => section.type === 'LogoCloud')).toBe(true)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'LogoCloud')
    expect(draft.props.logos).toEqual(props.logos)
    expect(findLinks(draft.props, 'block').map((hit) => hit.href)).toEqual([PARTNER])

    call(w, 'discard_change', { change_id: added.change.id }, publisher.agent)
    expect(call(w, 'get_page', { path: '/events' }).sections.map((section: { type: string }) => section.type)).not.toContain('LogoCloud')
  })

  it('fills a planned logo cloud from the section name, with placeholder alt text', () => {
    const composed = composePageFromPlan(pagePlanSchema.parse({
      title: 'Partners',
      template: 'standard',
      purpose: 'Show who supports the work',
      audience: 'Visitors',
      usage: 'standard',
      cta: { kind: 'none' },
      tone: 'neutral',
      sections: [{ type: 'logo cloud', purpose: 'Show supporters' }],
      summary: 'A partners page.',
    }))
    const cloud = composed.blocks.find((block) => block.type === 'LogoCloud')
    expect(cloud).toBeTruthy()
    expect(registry.validate({ id: 'b_logos01', type: 'LogoCloud', v: 1, props: cloud!.props }).ok).toBe(true)
    expect(JSON.stringify(cloud!.props)).toContain(PLACEHOLDER_MARK)
  })
})

describe('logo cloud static HTML', () => {
  const props = { heading: 'Our partners', greyscale: true, logos: [logo('Northwind Rescue'), logo('Harbour Animal Hospital', PARTNER)] }

  it('renders responsive logos with width and height, and no client script, on both themes', async () => {
    const rendered = await renderPageHtml({ doc: page(props), pageId: 'pg_logos', versionId: 'ver_1', path: '/partners', site: site() })
    const html = rendered.html
    expect(html).toContain('<div class="cards logo-cloud" role="list" aria-labelledby="b_logos01-heading">')
    expect(html).toContain('<h2 id="b_logos01-heading">Our partners</h2>')
    expect(html).toContain('<picture class="trust-logo">')
    expect(html).toContain('.logo-cloud a{color:inherit;text-decoration:none}')
    expect(html).toContain('alt="Northwind Rescue"')
    expect(html).toContain('alt="Harbour Animal Hospital"')
    expect(html).toContain(`href="${PARTNER}"`)
    expect(html).toContain('width="640"')
    expect(html).toContain('height="200"')
    expect(html).toContain(`sizes="${SIZES}"`)
    expect(html).toContain('type="image/avif"')
    expect(html).toContain('type="image/webp"')
    expect(html).toContain('/media/' + SAMPLE_MEDIA_ID + '-320.avif 320w')
    expect(html).toContain('/media/' + SAMPLE_MEDIA_ID + '-640.webp 640w')
    expect(html).not.toContain('1280w')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('javascript:')
    expect(rendered.csp).not.toContain('example.org/harbour')

    const colour = await renderPageHtml({
      doc: page({ logos: [logo('Northwind Rescue'), logo('Harbour Animal Hospital')] }),
      pageId: 'pg_logos',
      versionId: 'ver_1',
      path: '/partners',
      site: site(),
    })
    expect(colour.html).toContain('<div class="cards logo-cloud" role="list" aria-label="Partner and supporter logos">')
    expect(colour.html).not.toContain('class="trust-logo"')
    const start = colour.html.indexOf('<div class="cards logo-cloud"')
    const list = colour.html.slice(start, colour.html.indexOf('</div>', start))
    expect(list).not.toContain('<a')

    const unsafe = await renderPageHtml({
      doc: page({ logos: [logo('Northwind Rescue'), logo('Harbour Animal Hospital', 'javascript:alert(1)')] }),
      pageId: 'pg_logos',
      versionId: 'ver_1',
      path: '/partners',
      site: site(),
    })
    expect(unsafe.html).not.toContain('javascript:')
    expect(unsafe.html).toContain('alt="Harbour Animal Hospital"')

    const showcase = await renderPageHtml({
      doc: page(props),
      pageId: 'pg_logos',
      versionId: 'ver_1',
      path: '/partners',
      site: site({ brand: { ...defaultBrandDoc(), theme: 'showcase' } }),
    })
    expect(showcase.html).toContain('<picture class="trust-logo">')
    expect(showcase.html).toContain('<div class="cards logo-cloud"')
    expect(showcase.html).toContain(`sizes="${SIZES}"`)
    expect(showcase.html).toContain('width="640"')
    expect(showcase.html).toContain('body{font-size:18px;line-height:1.65}')
    expect(showcase.html).not.toContain('--fs-display:clamp(40px,8.2vw,78px)')
    expect(showcase.html).not.toContain('<script')
  })

  it('uses the logo slot when the file has no size, and leaves out a missing file', async () => {
    const preview = await renderPageHtml({
      doc: page(props),
      pageId: 'pg_logos',
      versionId: 'ver_1',
      path: '/partners',
      site: site({ media: {}, preview: true, mediaComplete: false }),
    })
    expect(preview.html).toContain('width="320"')
    expect(preview.html).toContain('height="160"')
    expect(preview.html).toContain('data-sample-photo')

    const gone = await renderPageHtml({
      doc: page({ logos: [logo('Northwind Rescue'), { logo: { media: 'med_00000000000000000000000099', alt: 'Missing' } }] }),
      pageId: 'pg_logos',
      versionId: 'ver_1',
      path: '/partners',
      site: site(),
    })
    expect(gone.html).toContain('alt="Northwind Rescue"')
    expect(gone.html).not.toContain('Missing')
    expect(gone.html).not.toContain('med_00000000000000000000000099')
  })

})
