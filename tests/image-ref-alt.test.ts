// A section image with no alt of its own uses the library photo's alt text and decorative flag.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { DEFAULT_CHECK_LEVELS } from '../shared/choices'
import { runChecks } from '../shared/checks'
import { imageAltOf } from '../shared/image-ref'
import { emptyPageDoc } from '../shared/page'
import { writeTarGz } from '../shared/plugins/archive'
import { media } from '../server/db/schema'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../server/services/render'
import { installPluginArchive } from '../server/services/plugins/install'
import { clearPluginRuntimes } from '../server/services/plugins/runtime'
import { editTemplate, getTemplate, getTemplateRules, listTemplates } from '../server/services/templates'
import { setBlockRegistry } from '../server/utils/state'
import { publishTemplate } from '../server/services/publish-now'
import { code, drain, world, type World, callOperation } from './agent-helpers'
import { IMG } from './helpers'
import { fixtureCoreRange } from './plugin-core-range'

afterEach(() => {
  setBlockRegistry(createDefaultRegistry())
  clearPluginRuntimes()
})

const REASON = 'The owner asked for this photo on the page.'
const call = (w: World, name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any

const PHOTO = IMG.media

function page(props: Record<string, unknown>) {
  const doc = emptyPageDoc('Dogs')
  doc.blocks = [{ id: 'b_plug0001', type: 'acme/Card', v: 1, props }]
  return doc
}

function catalog(over: Partial<MediaCatalogEntry> = {}): MediaCatalogEntry {
  return {
    id: PHOTO,
    width: 1280,
    height: 720,
    alt: 'A dog in the library',
    decorative: false,
    status: 'ready',
    kind: 'image',
    mime: 'image/jpeg',
    cropRatios: [],
    focalX: 640,
    focalY: 200,
    ...over,
  }
}

function site(entry: MediaCatalogEntry): SiteRenderContext {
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
    media: { [entry.id]: entry },
    mediaComplete: true,
    embeds: {},
  }
}

function heroDoc(image: Record<string, unknown>) {
  const doc = emptyPageDoc('Dogs')
  doc.blocks = [{ id: 'b_hero0001', type: 'Hero', v: 1, props: { heading: 'Dogs', image } }]
  return doc
}

function altProblems(result: { problems_to_fix?: { message: string }[] }) {
  return (result.problems_to_fix ?? []).map((problem) => problem.message).join(' ')
}

describe('image alt resolution', () => {
  it('keeps a placement alt, and otherwise uses the library alt and decorative flag', () => {
    expect(imageAltOf({ alt: 'On the section' }, { alt: 'In the library', decorative: true })).toEqual({ decorative: false, alt: 'On the section' })
    expect(imageAltOf({ media: PHOTO } as { alt?: string }, { alt: 'In the library', decorative: false })).toEqual({ decorative: false, alt: 'In the library' })
    expect(imageAltOf({ alt: '   ' }, { alt: 'In the library' })).toEqual({ decorative: false, alt: 'In the library' })
    expect(imageAltOf({}, { alt: null, decorative: true })).toEqual({ decorative: true, alt: '' })
    expect(imageAltOf({ decorative: true, alt: 'Ignored' })).toEqual({ decorative: true, alt: '' })
    expect(imageAltOf({}, { alt: null, decorative: false })).toEqual({ decorative: false, alt: '' })
  })

  it('blocks a photo with no description, and accepts the library description on a nested or plugin image', () => {
    const doc = page({ photo: { media: PHOTO }, shots: [{ media: PHOTO }] })
    const registry = createDefaultRegistry()
    const bare = runChecks(doc, registry, null)
    expect(bare.blocking.filter((issue) => /alt text/.test(issue.message)).map((issue) => issue.path)).toEqual([
      'blocks.0.props.photo',
      'blocks.0.props.shots.0',
    ])
    const library = new Map([[PHOTO, { alt: 'A dog in the library', decorative: false }]])
    const filled = runChecks(doc, registry, null, DEFAULT_CHECK_LEVELS, library)
    expect(filled.blocking.some((issue) => /alt text/.test(issue.message))).toBe(false)
    const decorative = runChecks(doc, registry, null, DEFAULT_CHECK_LEVELS, new Map([[PHOTO, { alt: null, decorative: true }]]))
    expect(decorative.blocking.some((issue) => /alt text/.test(issue.message))).toBe(false)
    const own = page({ photo: { media: PHOTO, alt: 'On the section' } })
    expect(runChecks(own, registry, null).blocking.some((issue) => /alt text/.test(issue.message))).toBe(false)
    const missing = runChecks(doc, registry, null, DEFAULT_CHECK_LEVELS, new Map([[PHOTO, { alt: '  ', decorative: false }]]))
    expect(missing.blocking.some((issue) => /alt text/.test(issue.message))).toBe(true)
  })
})

describe('rendering a placement', () => {
  it('uses the library alt and focal point, and keeps a placement alt', async () => {
    const entry = catalog()
    const inherited = await renderPageHtml({ doc: heroDoc({ media: PHOTO }), pageId: 'pg_dogs', versionId: 'ver_1', path: '/dogs', site: site(entry) })
    expect(inherited.html).toContain('alt="A dog in the library"')
    expect(inherited.html).toContain('object-position:50% 28%')
    const own = await renderPageHtml({ doc: heroDoc({ media: PHOTO, alt: 'A puppy in a blanket' }), pageId: 'pg_dogs', versionId: 'ver_1', path: '/dogs', site: site(entry) })
    expect(own.html).toContain('alt="A puppy in a blanket"')
    expect(own.html).not.toContain('A dog in the library')
    const quiet = await renderPageHtml({ doc: heroDoc({ media: PHOTO }), pageId: 'pg_dogs', versionId: 'ver_1', path: '/dogs', site: site(catalog({ alt: null, decorative: true })) })
    expect(quiet.html).not.toContain('A dog in the library')
    expect(quiet.html).toMatch(/\salt(?:=\"\"|(?=[\s/>]))/)
  })
})

describe('writing a section image', () => {
  it('publishes a hero, a gallery and an edited image that name the photo by id', async () => {
    const w = await world()
    const created = call(w, 'create_pages', {
      pages: [{ title: 'Dogs', page_type: 'standard', sections: [{ type: 'Hero', props: { heading: 'Dogs', image: { media: PHOTO } } }] }],
      reason: REASON,
    })
    expect(altProblems(created)).not.toMatch(/alt text/)
    const path = created.result.pages_created[0].path as string
    const hero = call(w, 'get_page', { path }).sections.find((section: { type: string }) => section.type === 'Hero')
    expect(hero.props.image).toEqual({ media: PHOTO })
    const added = call(w, 'add_component', {
      path,
      type: 'Gallery',
      props: { images: [{ media: PHOTO }, { media: PHOTO, alt: 'A second view' }] },
      change_id: created.change.id,
      reason: REASON,
    })
    expect(altProblems(added)).not.toMatch(/alt text/)
    const edited = call(w, 'edit_component', {
      page_id: w.pageId,
      block_id: call(w, 'get_page', { page_id: w.pageId }).sections.find((section: { type: string }) => section.type === 'Hero').block_id,
      props: { image: { media: PHOTO } },
      change_id: created.change.id,
      reason: REASON,
    })
    expect(altProblems(edited)).not.toMatch(/alt text/)
    call(w, 'publish_change', { change_id: created.change.id, reason: REASON })
    await drain(w)
    expect(call(w, 'get_page', { path }).page.is_live).toBe(true)
    expect(call(w, 'get_page', { page_id: w.pageId }).page.is_live).toBe(true)
  })

  it('still blocks a photo with no alt text, and accepts a decorative library photo', async () => {
    const w = await world()
    w.ctx.db.update(media).set({ alt: null, decorative: false }).where(eq(media.id, PHOTO)).run()
    const bare = call(w, 'create_page', {
      title: 'Bare photo',
      page_type: 'standard',
      sections: [{ type: 'Image', props: { image: { media: PHOTO } } }],
      reason: REASON,
    })
    expect(altProblems(bare)).toMatch(/alt text/)
    expect(await code(() => call(w, 'publish_change', { change_id: bare.change.id, reason: REASON }))).toBe('validation_failed')

    w.ctx.db.update(media).set({ alt: null, decorative: true }).where(eq(media.id, PHOTO)).run()
    const pattern = call(w, 'create_page', {
      title: 'Pattern',
      page_type: 'standard',
      sections: [{ type: 'Image', props: { image: { media: PHOTO } } }],
      reason: REASON,
    })
    expect(altProblems(pattern)).not.toMatch(/alt text/)
    call(w, 'publish_change', { change_id: pattern.change.id, reason: REASON })
    await drain(w)
    expect(call(w, 'get_page', { path: '/pattern' }).page.is_live).toBe(true)
  })

  it('accepts a plugin image prop that names the photo by id', async () => {
    const w = await world()
    const manifest = {
      id: 'photo-note',
      name: 'photo-note',
      version: '1.0.0',
      sitebuilder: fixtureCoreRange,
      permissions: ['blocks'],
      csp: { img: [], frame: [], script: [], connect: [], font: [] },
      blocks: [{
        type: 'Card',
        v: 1,
        label: 'Card',
        category: 'Media',
        props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true }, photo: { type: 'image' } } },
        template: 'card.html',
        example: { heading: 'Hello' },
      }],
    }
    const archive = writeTarGz([
      { path: 'plugin.json', bytes: Buffer.from(JSON.stringify(manifest)) },
      { path: 'card.html', bytes: Buffer.from('<section><h2>{{heading}}</h2></section>') },
    ])
    await installPluginArchive(w.ctx, w.admin, archive, null)
    await drain(w)
    if (!getTemplateRules(w.ctx, 'standard')?.allowedBlocks.includes('photo-note/Card')) {
      const row = listTemplates(w.ctx).find((template) => template.key === 'standard')
      if (!row) throw new Error('missing standard template')
      const current = getTemplate(w.ctx, row.id)
      editTemplate(w.ctx, w.admin, row.id, current.revision, { ...current.doc, allowedBlocks: [...current.doc.allowedBlocks, 'photo-note/Card'] })
      publishTemplate(w.ctx, w.admin, row.id)
      await drain(w)
    }
    expect(getTemplateRules(w.ctx, 'standard')?.allowedBlocks).toContain('photo-note/Card')
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'photo-note/Card',
      props: { heading: 'A dog', photo: { media: PHOTO } },
      reason: REASON,
    })
    expect(altProblems(added)).not.toMatch(/alt text/)
    const blockId = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'photo-note/Card').block_id
    const edited = call(w, 'edit_component', {
      path: '/events',
      block_id: blockId,
      props: { photo: { media: PHOTO, alt: 'On this card' } },
      change_id: added.change.id,
      reason: REASON,
    })
    expect(altProblems(edited)).not.toMatch(/alt text/)
    const stored = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'photo-note/Card')
    expect(stored.props.photo).toEqual({ media: PHOTO, alt: 'On this card' })
  })
})
