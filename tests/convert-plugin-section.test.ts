// A testimonials or team plugin section becomes the core section in one draft. One undo puts the plugin section back.
// The plugin templates and CSS are unchanged, so the example still renders the committed markup and scoped CSS.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { RECIPES } from '../server/services/agent/mcp-docs'
import { readDoc, requirePage } from '../server/services/pages'
import { renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../server/services/render'
import { installPluginArchive } from '../server/services/plugins/install'
import { testRenderPlugin } from '../server/services/plugins/render-check'
import { clearPluginRuntimes } from '../server/services/plugins/runtime'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { sanitizeCss } from '../shared/css/sanitize'
import { emptyPageDoc } from '../shared/page'
import { packSource } from '../shared/plugins/repo'
import { setBlockRegistry } from '../server/utils/state'
import { IMG } from './helpers'
import { callOperation, drain, world, type World } from './agent-helpers'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const official = join(root, 'plugins/official')
const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/plugin-sections')
const REASON = 'The owner asked to use the core section.'
const SHEET = 'a { text-underline-offset: 0.15em; }'
const call = (w: World, name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any

const quotes = {
  heading: 'What neighbours say',
  items: [
    { quote: 'The pantry was warm.', name: 'Ada', role: 'Neighbour', photo: IMG },
    { quote: 'I come every week.', name: 'Sam', role: 'Volunteer' },
  ],
}
const people = {
  heading: 'The pantry team',
  intro: 'The people who open the door.',
  people: [
    { name: 'Ada', role: 'Coordinator', bio: 'Opens the door on Mondays.', photo: IMG },
    { name: 'Sam', role: 'Volunteer', bio: 'Packs the parcels.' },
  ],
}

afterEach(() => {
  setBlockRegistry(createDefaultRegistry())
  clearPluginRuntimes()
})

function manifestOf(id: string) {
  return JSON.parse(readFileSync(join(official, id, 'plugin.json'), 'utf8')) as {
    version: string
    blocks: { agent: { describe: string } }[]
  }
}

describe('convert-plugin-section', () => {
  it('names the mapping, and says so when a prop has no core field', () => {
    const recipe = RECIPES.find((item) => item.id === 'convert-plugin-section')
    expect(recipe?.title).toContain('core section')
    const steps = recipe?.steps ?? ''
    expect(steps).toContain('heading → heading')
    expect(steps).toContain('items → items, same order')
    expect(steps).toContain('items.quote → items.quote')
    expect(steps).toContain('items.name → items.name')
    expect(steps).toContain('items.role → items.role')
    expect(steps).toContain('items.photo → items.photo')
    expect(steps).toContain('Set layout to cards')
    expect(steps).toContain('intro → intro')
    expect(steps).toContain('people → people, same order')
    expect(steps).toContain('people.name → name')
    expect(steps).toContain('people.role → role')
    expect(steps).toContain('people.bio → bio')
    expect(steps).toContain('people.photo → photo')
    expect(steps).toContain('Set layout to grid')
    expect(steps).toContain('If a prop is not in this list, stop and tell the person the prop name. Do not drop it.')
    expect(steps).toContain('set_block_css')
    expect(steps).toContain('One change_id')
    expect(steps).toContain('undo_change')
    expect(steps).not.toMatch(/never[-_ ]list/i)
  })

  it('converts both plugin sections in one draft, and one undo restores them', async () => {
    expect(manifestOf('testimonials').version).toBe('1.0.3')
    expect(manifestOf('testimonials').blocks[0]!.agent.describe).toBe('Superseded by the core Testimonials section')
    expect(manifestOf('team-grid').version).toBe('1.0.3')
    expect(manifestOf('team-grid').blocks[0]!.agent.describe).toBe('Superseded by the core Team section')

    const w = await world()
    const quotesPack = packSource(join(official, 'testimonials'))
    const teamPack = packSource(join(official, 'team-grid'))
    const installedQuotes = await installPluginArchive(w.ctx, w.admin, quotesPack.archive, null)
    expect(installedQuotes.status).toBe('enabled')
    await drain(w)
    const installedTeam = await installPluginArchive(w.ctx, w.admin, teamPack.archive, null)
    expect(installedTeam.status).toBe('enabled')
    await drain(w)

    const listed = call(w, 'list_components', { types: ['testimonials/Testimonials', 'team-grid/Team'], detail: 'summary' })
    expect(listed.components.find((item: { type: string }) => item.type === 'testimonials/Testimonials').purpose).toBe('Superseded by the core Testimonials section')
    expect(listed.components.find((item: { type: string }) => item.type === 'team-grid/Team').purpose).toBe('Superseded by the core Team section')

    const added = call(w, 'add_component', { path: '/events', type: 'testimonials/Testimonials', index: 1, props: quotes, reason: REASON })
    const setupId = added.change.id as string
    const quotesId = added.result.sections_now.find((section: { type: string }) => section.type === 'testimonials/Testimonials').block_id as string
    call(w, 'add_component', { path: '/events', type: 'team-grid/Team', index: 2, props: people, change_id: setupId, reason: REASON })
    call(w, 'set_block_css', { path: '/events', block_id: quotesId, css: SHEET, change_id: setupId, reason: REASON })
    call(w, 'publish_change', { change_id: setupId })
    await drain(w)

    const published = () => readDoc(w.ctx, requirePage(w.ctx, w.pageId).publishedVersionId!)
    const before = JSON.stringify(published().blocks)
    const neighbours = published().blocks
    expect(neighbours.map((block) => block.type)).toEqual(['RichText', 'testimonials/Testimonials', 'team-grid/Team', 'Hero'])

    const draft = call(w, 'get_page', { path: '/events' })
    const quoteSection = draft.sections.find((section: { type: string }) => section.type === 'testimonials/Testimonials')
    const teamSection = draft.sections.find((section: { type: string }) => section.type === 'team-grid/Team')
    const converted = call(w, 'add_component', {
      path: '/events',
      type: 'Testimonials',
      index: quoteSection.index,
      props: { ...quotes, layout: 'cards' },
      reason: REASON,
    })
    const changeId = converted.change.id as string
    expect(call(w, 'list_changes', { status: 'open' }).changes).toHaveLength(1)
    const coreQuotesId = converted.result.sections_now.find((section: { type: string }) => section.type === 'Testimonials').block_id as string
    call(w, 'set_block_css', { path: '/events', block_id: coreQuotesId, css: quoteSection.css, change_id: changeId, reason: REASON })
    call(w, 'remove_component', { path: '/events', block_id: quoteSection.block_id, change_id: changeId, reason: REASON })
    const teamAdded = call(w, 'add_component', {
      path: '/events',
      type: 'Team',
      index: teamSection.index,
      props: { ...people, layout: 'grid' },
      change_id: changeId,
      reason: REASON,
    })
    call(w, 'remove_component', { path: '/events', block_id: teamSection.block_id, change_id: changeId, reason: REASON })
    expect(teamAdded.change.id).toBe(changeId)
    expect(call(w, 'list_changes', { status: 'open' }).changes.map((change: { change_id: string }) => change.change_id)).toEqual([changeId])

    const after = call(w, 'get_page', { path: '/events' })
    expect(after.sections.map((section: { type: string }) => section.type)).toEqual(['RichText', 'Testimonials', 'Team', 'Hero'])
    expect(after.sections[0].block_id).toBe(neighbours[0]!.id)
    expect(after.sections[3].block_id).toBe(neighbours[3]!.id)
    expect(after.sections[1].props).toEqual({ ...quotes, layout: 'cards' })
    expect(after.sections[1].css).toBe(SHEET)
    expect(after.sections[2].props).toEqual({ ...people, layout: 'grid' })
    expect(after.sections[2].custom_css).toBe(false)
    const registry = createDefaultRegistry()
    expect(registry.validate({ id: after.sections[1].block_id, type: 'Testimonials', v: 1, props: after.sections[1].props }).ok).toBe(true)
    expect(registry.validate({ id: after.sections[2].block_id, type: 'Team', v: 1, props: after.sections[2].props }).ok).toBe(true)

    call(w, 'publish_change', { change_id: changeId })
    await drain(w)
    const live = published().blocks
    expect(live.map((block) => block.type)).toEqual(['RichText', 'Testimonials', 'Team', 'Hero'])
    expect(live[1]!.props).toEqual({ ...quotes, layout: 'cards' })
    expect(live[1]!.css).toBe(SHEET)
    expect(live[2]!.props).toEqual({ ...people, layout: 'grid' })

    const undone = await call(w, 'undo_change', { change_id: changeId, reason: REASON })
    expect(undone.result.undo_goes_live).toBe(true)
    await drain(w)
    expect(JSON.stringify(published().blocks)).toBe(before)
  })
})

function media(): MediaCatalogEntry {
  return {
    id: 'med_00000000000000000000000001',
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

function site(pluginBlocks: SiteRenderContext['pluginBlocks']): SiteRenderContext {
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
    media: { med_00000000000000000000000001: media() },
    mediaComplete: true,
    embeds: {},
    pluginBlocks,
  }
}

function styleOf(html: string): string {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (style === undefined) throw new Error('missing style tag')
  return style
}

describe('plugin sections still render', () => {
  async function drawn(id: string, type: string, blockId: string) {
    const packed = packSource(join(official, id))
    const checked = await testRenderPlugin({ manifest: packed.manifest, files: packed.files })
    expect(checked.ok).toBe(true)
    if (!checked.ok) throw new Error('plugin did not render')
    const runtime = checked.blocks[0]!
    const doc = emptyPageDoc('Plugin')
    doc.blocks = [{ id: blockId, type, v: 1, props: packed.manifest.blocks[0]!.example as Record<string, unknown> }]
    const html = (await renderPageHtml({
      doc,
      pageId: 'pg_plugin',
      versionId: 'ver_1',
      path: '/plugin',
      site: site({ [type]: runtime }),
    })).html
    const section = html.match(new RegExp(`<section data-sb-plugin="${type.replace('/', '\\/')}"[\\s\\S]*?<\\/section>`))?.[0]
    if (!section) throw new Error(`missing ${type} section`)
    const css = sanitizeCss(runtime.css, { scope: 'plugin', pluginType: type, mode: 'emit' })
    return { section, css, html }
  }

  it('renders the testimonials example byte for byte', async () => {
    const { section, css, html } = await drawn('testimonials', 'testimonials/Testimonials', 'b_plugquotes')
    expect(section).toBe(readFileSync(join(fixtures, 'testimonials-section.html'), 'utf8'))
    expect(css).toBe(readFileSync(join(fixtures, 'testimonials.css.txt'), 'utf8'))
    expect(styleOf(html)).toContain(css)
    expect(section).not.toContain('Superseded')
  })

  it('renders the team example byte for byte', async () => {
    const { section, css, html } = await drawn('team-grid', 'team-grid/Team', 'b_plugteam')
    expect(section).toBe(readFileSync(join(fixtures, 'team-section.html'), 'utf8'))
    expect(css).toBe(readFileSync(join(fixtures, 'team.css.txt'), 'utf8'))
    expect(styleOf(html)).toContain(css)
    expect(section).not.toContain('Superseded')
  })
})
