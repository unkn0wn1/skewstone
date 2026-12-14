import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blockCatalog, fieldsForBlock, imageSlotFor, setPluginCatalog } from '../app/utils/block-fields'
import { renderPageHtml, teamUsesPrimitives, type MediaCatalogEntry, type SiteRenderContext } from '../server/services/render'
import { testRenderPlugin } from '../server/services/plugins/render-check'
import { findLinks } from '../shared/agent/content'
import { defaultBrandDoc } from '../shared/brand'
import { CORE_BLOCKS, SAMPLE_MEDIA_ID, Team } from '../shared/blocks/library'
import { createDefaultRegistry, createRegistry } from '../shared/blocks/registry'
import { isGlassType } from '../shared/glass'
import { composePageFromPlan, resolveBlockType } from '../shared/page-compose'
import { emptyPageDoc } from '../shared/page'
import { PLACEHOLDER_MARK, pagePlanSchema } from '../shared/page-brief'
import { blockDefinitions } from '../shared/plugins/manifest'
import { packSource } from '../shared/plugins/repo'
import { TEAM_CSS, darkSectionCss, DEFAULT_THEME_TOKENS } from '../shared/theme-css'
import { STARTER_TEMPLATES } from '../server/services/seed-data'
import { addToken, callOperation, code, world, type World } from './agent-helpers'

const registry = createDefaultRegistry()
const MAIL = 'mailto:alex@example.org'
const HIDDEN_BIO = 'This biography must stay stored and stay off the page.'

const person = (extra: Record<string, unknown> = {}) => ({ name: 'Alex', role: 'Coordinator', ...extra })

function block(props: Record<string, unknown>) {
  return { id: 'b_team01', type: 'Team', v: 1, props }
}

function media(overrides: Partial<MediaCatalogEntry> = {}): MediaCatalogEntry {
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
  const doc = emptyPageDoc('Team')
  doc.blocks = [block(props)]
  return doc
}

const call = (w: World, name: string, input: Record<string, unknown>, agent = w.agent) => callOperation(w.ctx, agent, name, input) as any

function styleOf(html: string): string {
  return html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
}

function sectionOf(html: string): string {
  const start = html.indexOf('<section')
  const end = html.indexOf('</section>')
  return html.slice(start, end)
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

const photo = { media: SAMPLE_MEDIA_ID, alt: 'Alex at the door' }
const linked = { label: 'Write to Alex', href: MAIL }

describe('team validation', () => {
  it('accepts one to 24 people and the same links as other sections', () => {
    expect(registry.validate(block(Team.sample as Record<string, unknown>)).ok).toBe(true)
    expect(registry.validate(block({ people: [person()], layout: 'names' })).ok).toBe(true)
    const many = registry.validate(block({ people: Array.from({ length: 24 }, (_, i) => person({ name: `Person ${i + 1}` })) }))
    expect(many.ok).toBe(true)
    for (const href of ['https://example.org/alex', 'http://example.org/alex', MAIL, 'tel:+15551212', '/team', '#alex']) {
      expect(registry.validate(block({ people: [person({ link: { label: 'Alex', href } })] })).ok, href).toBe(true)
    }
  })

  it('rejects an empty list, a blank name, a long bio and an unsafe link', () => {
    const empty = registry.validate(block({ people: [] }))
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.issues.some((issue) => /at least one person/i.test(issue.message))).toBe(true)

    const tooMany = registry.validate(block({ people: Array.from({ length: 25 }, (_, i) => person({ name: `Person ${i + 1}` })) }))
    expect(tooMany.ok).toBe(false)
    if (!tooMany.ok) expect(tooMany.issues.some((issue) => /24 people/i.test(issue.message))).toBe(true)

    const blank = registry.validate(block({ people: [person({ name: '  ' })] }))
    expect(blank.ok).toBe(false)
    if (!blank.ok) expect(blank.issues.some((issue) => issue.message === 'This is needed.')).toBe(true)

    const bio = registry.validate(block({ people: [person({ bio: 'x'.repeat(281) })] }))
    expect(bio.ok).toBe(false)
    if (!bio.ok) expect(bio.issues.some((issue) => /280/.test(issue.message))).toBe(true)

    const script = registry.validate(block({ people: [person({ link: { label: 'Site', href: 'javascript:alert(1)' } })] }))
    expect(script.ok).toBe(false)
    if (!script.ok) expect(script.issues.some((issue) => issue.message === 'Links must start with https://, http://, mailto:, tel:, / or #.')).toBe(true)

    const label = registry.validate(block({ people: [person({ link: { label: '', href: MAIL } })] }))
    expect(label.ok).toBe(false)
    if (!label.ok) expect(label.issues.some((issue) => issue.message === 'Add the button text.')).toBe(true)

    const longLabel = registry.validate(block({ people: [person({ link: { label: 'x'.repeat(41), href: MAIL } })] }))
    expect(longLabel.ok).toBe(false)
    if (!longLabel.ok) expect(longLabel.issues.some((issue) => issue.message === 'Keep button text under 40 characters.')).toBe(true)
  })

  it('keeps photos and bios when the layout is names', () => {
    const stored = { layout: 'names', people: [person({ bio: HIDDEN_BIO, photo })] }
    const checked = registry.validate(block(stored))
    expect(checked.ok).toBe(true)
    if (checked.ok) {
      const people = checked.props.people as Record<string, unknown>[]
      expect(people[0]).toMatchObject({ bio: HIDDEN_BIO, photo })
    }
  })

  it('describes people, a square photo and a link', () => {
    const fields = fieldsForBlock('Team')
    expect(fields.find((field) => field.name === 'heading')).toMatchObject({ kind: 'text', label: 'Heading', optional: true, max: 80 })
    expect(fields.find((field) => field.name === 'intro')).toMatchObject({ kind: 'textarea', label: 'Introduction', optional: true, max: 240 })
    expect(fields.find((field) => field.name === 'layout')).toMatchObject({ kind: 'enum', label: 'Layout', options: ['grid', 'list', 'names'] })
    const list = fields.find((field) => field.name === 'people')
    expect(list).toMatchObject({ kind: 'list', label: 'People', optional: false })
    expect(list?.item?.map((field) => field.name)).toEqual(['name', 'role', 'photo', 'bio', 'link'])
    expect(list?.item?.find((field) => field.name === 'name')).toMatchObject({ kind: 'text', label: 'Name', optional: false, max: 80 })
    expect(list?.item?.find((field) => field.name === 'role')).toMatchObject({ kind: 'text', label: 'Role', optional: true })
    expect(list?.item?.find((field) => field.name === 'photo')).toMatchObject({ kind: 'image', label: 'Photo', optional: true })
    expect(list?.item?.find((field) => field.name === 'bio')).toMatchObject({ kind: 'textarea', label: 'Bio', optional: true, max: 280 })
    expect(list?.item?.find((field) => field.name === 'link')).toMatchObject({ kind: 'link', label: 'Link', optional: true })
    expect(imageSlotFor('Team', 'people.0.photo')).toEqual({ width: 640, height: 640, ratio: '1:1' })
  })
})

describe('team for an agent', () => {
  it('adds a person through the same draft op, and discards it', async () => {
    const w = await world()
    const described = call(w, 'describe_op', { name: 'add_component' })
    expect(described.undo).toEqual({ kind: 'draft' })

    const full = call(w, 'list_components', { types: ['Team'] })
    expect(full.components[0].type).toBe('Team')
    expect(full.components[0].label).toBe('Team')
    expect(full.components[0].props_schema.required).toEqual(['people'])
    expect(full.components[0].avoid_when).toMatch(/invent a person/i)
    const summary = call(w, 'list_components', { types: ['Team'], detail: 'summary' })
    expect(summary.components[0].fields).toEqual(expect.arrayContaining(['people*', 'heading', 'layout']))
    expect(summary.components[0].fields).not.toContain('layout*')

    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    expect(await code(() => call(w, 'add_component', { path: '/events', type: 'Team', props: { people: [] }, reason: 'Nobody named.' }, publisher.agent))).toBe('validation_failed')
    expect(call(w, 'get_page', { path: '/events' }).sections.map((section: { type: string }) => section.type)).not.toContain('Team')

    const props = { heading: 'The team', layout: 'list', people: [person({ bio: 'Opens the door.', link: linked })] }
    const added = call(w, 'add_component', { path: '/events', type: 'Team', props, reason: 'The owner named Alex.' }, publisher.agent)
    expect(added.change.id).toMatch(/^chg_/)
    const draft = call(w, 'get_page', { path: '/events' }).sections.find((section: { type: string }) => section.type === 'Team')
    expect(draft.props.people[0].name).toBe('Alex')
    expect(findLinks(draft.props, 'block').map((hit) => hit.href)).toEqual([MAIL])

    call(w, 'discard_change', { change_id: added.change.id }, publisher.agent)
    expect(call(w, 'get_page', { path: '/events' }).sections.map((section: { type: string }) => section.type)).not.toContain('Team')
  })

  it('fills a planned team from the section name, and does not claim the plugin type', () => {
    expect(resolveBlockType('team')).toBe('Team')
    expect(resolveBlockType('staff')).toBe('Team')
    expect(resolveBlockType('the team')).toBe('Team')
    expect(resolveBlockType('Team')).toBe('Team')
    expect(resolveBlockType('team grid')).toBeNull()
    expect(resolveBlockType('team-grid/Team')).toBeNull()

    const composed = composePageFromPlan(pagePlanSchema.parse({
      title: 'Our people',
      template: 'standard',
      purpose: 'Show the people the owner named',
      audience: 'Visitors',
      usage: 'standard',
      cta: { kind: 'none' },
      tone: 'neutral',
      sections: [{ type: 'the team', purpose: 'Name the staff' }],
      summary: 'A team page.',
    }))
    const team = composed.blocks.find((block) => block.type === 'Team')
    expect(team).toBeTruthy()
    expect(registry.validate({ id: 'b_team01', type: 'Team', v: 1, props: team!.props }).ok).toBe(true)
    expect(JSON.stringify(team!.props)).toContain(PLACEHOLDER_MARK)
    expect(composed.blocks.filter((block) => block.type === 'Team')).toHaveLength(1)
  })

  it('is allowed on the broad page types and not on a story', () => {
    expect(STARTER_TEMPLATES.home?.allowedBlocks).toContain('Team')
    expect(STARTER_TEMPLATES.standard?.allowedBlocks).toContain('Team')
    expect(STARTER_TEMPLATES.campaign?.allowedBlocks).toContain('Team')
    expect(STARTER_TEMPLATES.story?.allowedBlocks).not.toContain('Team')
  })
})

describe('team and the official plugin', () => {
  const packed = packSource(join(dirname(fileURLToPath(import.meta.url)), '../plugins/official/team-grid'))

  it('registers both types, with different labels, in the catalog and for an agent', async () => {
    const defs = blockDefinitions(packed.manifest, 'official')
    expect(defs.map((def) => def.type)).toEqual(['team-grid/Team'])
    const both = createRegistry([...CORE_BLOCKS, ...defs])
    expect(both.get('Team')?.label).toBe('Team')
    expect(both.get('team-grid/Team')?.label).toBe('Team grid')
    expect(isGlassType('Team')).toBe(false)
    expect(isGlassType('team-grid/Team')).toBe(false)

    setPluginCatalog([{
      type: 'team-grid/Team',
      label: 'Team grid',
      category: 'Lists',
      trust: 'Official',
      version: 1,
      sample: packed.manifest.blocks[0]!.example as Record<string, unknown>,
      imageSlots: { 'people.photo': { width: 640, height: 640 } },
      fields: [],
    }])
    const catalog = blockCatalog()
    const core = catalog.find((item) => item.type === 'Team')
    expect(core?.label).toBe('Team')
    expect(core?.plugin).toBeUndefined()
    expect(catalog.find((item) => item.type === 'team-grid/Team')).toMatchObject({ label: 'Team grid', plugin: true })
    setPluginCatalog([])

    const w = await world()
    w.ctx.registry = both
    const listed = call(w, 'list_components', { types: ['Team', 'team-grid/Team'], detail: 'summary' })
    expect(listed.components.map((item: { type: string; label: string }) => [item.type, item.label])).toEqual([
      ['Team', 'Team'],
      ['team-grid/Team', 'Team grid'],
    ])
    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const added = call(w, 'add_component', {
      path: '/events',
      type: 'Team',
      props: { people: [person()] },
      reason: 'The owner named Alex.',
    }, publisher.agent)
    const types = call(w, 'get_page', { path: '/events' }).sections.map((section: { type: string }) => section.type)
    expect(types).toContain('Team')
    expect(types).not.toContain('team-grid/Team')
    call(w, 'discard_change', { change_id: added.change.id }, publisher.agent)
  })

  it('leaves a plugin-only page on the plugin markup, and draws both when both are on the page', async () => {
    const drawn = await testRenderPlugin({ manifest: packed.manifest, files: packed.files })
    expect(drawn.ok).toBe(true)
    if (!drawn.ok) return
    const runtime = drawn.blocks[0]!
    expect(runtime.storedType).toBe('team-grid/Team')
    const example = packed.manifest.blocks[0]!.example as Record<string, unknown>
    const pluginDoc = emptyPageDoc('Plugin team')
    pluginDoc.blocks = [{ id: 'b_plugteam', type: 'team-grid/Team', v: 1, props: example }]
    const pluginOnly = await renderPageHtml({
      doc: pluginDoc,
      pageId: 'pg_plugin',
      versionId: 'ver_1',
      path: '/team',
      site: site({ pluginBlocks: { 'team-grid/Team': runtime } }),
    })
    expect(pluginOnly.html).toContain('The pantry team')
    expect(pluginOnly.html).toContain('class="team-grid"')
    expect(pluginOnly.html).toContain('data-sb-plugin="team-grid/Team"')
    expect(pluginOnly.html).not.toContain('class="cards team"')
    expect(pluginOnly.html).not.toContain(TEAM_CSS.trim())

    const bothDoc = emptyPageDoc('Both teams')
    bothDoc.blocks = [
      { id: 'b_coreteam', type: 'Team', v: 1, props: Team.sample as Record<string, unknown> },
      { id: 'b_plugteam', type: 'team-grid/Team', v: 1, props: example },
    ]
    const both = await renderPageHtml({
      doc: bothDoc,
      pageId: 'pg_both',
      versionId: 'ver_1',
      path: '/team',
      site: site({ pluginBlocks: { 'team-grid/Team': runtime } }),
    })
    expect(both.html).toContain('class="cards team"')
    expect(both.html).toContain('class="team-grid"')
    expect(both.html).toContain(TEAM_CSS.trim())
    expect(both.html).toContain('The pantry team')
  })
})

describe('team static HTML', () => {
  const people = [
    person({ bio: 'Opens the door.', photo, link: linked }),
    { name: 'Sam', role: 'Volunteer', bio: HIDDEN_BIO, photo },
  ]

  it('draws a list of people, with names as headings on grid and list', async () => {
    const grid = await renderPageHtml({ doc: page({ heading: 'The team', intro: 'Real people.', people }), pageId: 'pg_team', versionId: 'ver_1', path: '/team', site: site() })
    expect(grid.html).toContain('<ul class="cards team" aria-labelledby="b_team01-heading">')
    expect(grid.html).toContain('<h3>Alex</h3>')
    expect(grid.html).toContain('<h3>Sam</h3>')
    expect(grid.html).toContain('class="sk-r1"')
    expect(grid.html).toContain('class="team-bio"')
    expect(grid.html).toContain(`href="${MAIL}"`)
    expect(grid.html).toContain(TEAM_CSS.trim())
    expect(grid.html).toContain('.sk-r1')
    expect(grid.html).not.toContain('<script')
    expect(grid.deps.media).toContain(SAMPLE_MEDIA_ID)
    expect(teamUsesPrimitives({ people })).toBe(true)

    const list = await renderPageHtml({ doc: page({ heading: 'The team', layout: 'list', people }), pageId: 'pg_team', versionId: 'ver_1', path: '/team', site: site() })
    expect(list.html).toContain('class="cards team team-list sk-list"')
    expect(list.html).toContain('class="sk-avatar"')
    expect(list.html).toContain('class="btn-link"')
    expect(list.html).toContain('<h3>Alex</h3>')
    expect(list.html).toContain(HIDDEN_BIO)

    const unsafe = await renderPageHtml({
      doc: page({ people: [{ name: '<img src=x onerror=alert(1)>', role: 'Coordinator' }] }),
      pageId: 'pg_team',
      versionId: 'ver_1',
      path: '/team',
      site: site(),
    })
    expect(unsafe.html).not.toContain('<img src=x')
    expect(unsafe.html).toContain('&lt;img')
  })

  it('ignores photos and bios on names, and still shows roles and links', async () => {
    const names = await renderPageHtml({
      doc: page({ heading: 'Trustees', layout: 'names', people }),
      pageId: 'pg_team',
      versionId: 'ver_1',
      path: '/team',
      site: site(),
    })
    expect(names.html).toContain('<ul class="team-names" aria-labelledby="b_team01-heading">')
    expect(names.html).toContain('class="team-name"')
    expect(names.html).toContain('Coordinator')
    expect(names.html).toContain(`href="${MAIL}"`)
    expect(names.html).not.toContain(HIDDEN_BIO)
    expect(names.html).not.toContain('Opens the door.')
    expect(names.html).not.toContain('<h3>')
    expect(names.html).not.toContain('class="sk-r1"')
    expect(names.html).not.toContain('class="sk-avatar"')
    expect(names.html).not.toContain(SAMPLE_MEDIA_ID)
    expect(names.deps.media).not.toContain(SAMPLE_MEDIA_ID)
    expect(names.html).toContain(TEAM_CSS.trim())
    expect(names.html).toContain('.btn-link')
  })

  it('places the sheet after the theme layer and before site CSS, on both themes', async () => {
    const branded = await renderPageHtml({
      doc: page({ heading: 'The team', people, background: 'dark' }),
      pageId: 'pg_team',
      versionId: 'ver_1',
      path: '/team',
      site: site({ brand: { ...defaultBrandDoc(), customCss: '.team{color:var(--ink)}' } }),
    })
    const style = styleOf(branded.html)
    expect(style.indexOf(TEAM_CSS.trim())).toBeGreaterThan(style.indexOf(darkSectionCss(DEFAULT_THEME_TOKENS).trim()))
    expect(style.indexOf('.team{color:var(--ink)}')).toBeGreaterThan(style.indexOf(TEAM_CSS.trim()))

    const showcase = await renderPageHtml({
      doc: page({ heading: 'The team', people }),
      pageId: 'pg_team',
      versionId: 'ver_1',
      path: '/team',
      site: site({ brand: { ...defaultBrandDoc(), theme: 'showcase' } }),
    })
    const plain = await renderPageHtml({
      doc: page({ heading: 'The team', people }),
      pageId: 'pg_team',
      versionId: 'ver_1',
      path: '/team',
      site: site(),
    })
    expect(sectionOf(showcase.html)).toBe(sectionOf(plain.html))
  })

  it('stays inside the variant specificity cap', () => {
    expect(TEAM_CSS).not.toMatch(/:where\([^)]*,/)
    expect(TEAM_CSS).not.toContain('@keyframes')
    expect(TEAM_CSS).not.toContain('#')
    const rules = TEAM_CSS.split('\n').filter((line) => line.includes('{') && !line.trim().startsWith('@'))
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
  })
})
