// "Can or can't, AI is just her" (Spencer, 2 Dec 2026), merged onto main with his decisions of 2 Dec 16:53 BKK:
// - Ladder: Operator (the flag, god mode) > Admin > Editor > Publisher, each inherits the one below. Approvers became admins.
// - Either a role can edit a thing or it can't. If it can, it edits AND publishes it. No second person, no review queue.
// - A token is the person who owns it: the same can() rules for the builder, the assistant and the agent API.
// - A page must have an address before it is published (any address), otherwise the publish call errors. Nothing is confirmed.
// - Editors do everything except settings: menus, brand, site parts, plugins (including install), and page types.
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { pages, reviews } from '../server/db/schema'
import { createUser } from '../server/services/auth'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { editBrand, getBrand } from '../server/services/brand'
import { applyPageOps, binPage, createPage, getPage, restoreFromBin } from '../server/services/pages'
import { unpublishPage } from '../server/services/publish'
import { publishPage, publishSitePart } from '../server/services/publish-now'
import { editSitePart, getSitePart } from '../server/services/site-parts'
import { createTemplateDraft } from '../server/services/templates'
import { toolsFor } from '../shared/ai-tasks'
import { can, type Role } from '../shared/roles'
import { richTextFromParagraphs } from '../shared/richtext'
import { PASSWORD_FOR_TESTS, code, drain, world, type World, callOperation } from './agent-helpers'

const REASON = 'The person asked for this'
const text = (s: string) => ({ type: 'RichText', props: { content: richTextFromParagraphs([s]) } })
type Who = { id: string; role: Role; isOperator: boolean }
type Ladder = 'publisher' | 'designer' | 'admin'

async function site() {
  const w = await world()
  const { user } = createUser(w.ctx, { email: 'kate@example.org', name: 'Kate', role: 'publisher', password: PASSWORD_FOR_TESTS })
  const people: Record<Ladder, Who> = { publisher: { id: user.id, role: 'publisher', isOperator: false }, designer: w.editor, admin: w.admin }
  return { ...w, people }
}
type Site = Awaited<ReturnType<typeof site>>

function tokenFor(w: Site, role: Ladder) {
  const made = createAgentToken(w.ctx, w.admin, { name: `${role} agent`, access: 'draft', ownerUserId: w.people[role].id })
  return authenticateAgent(w.ctx, made.secret, null)
}
const asAgent = (w: World, agent: ReturnType<typeof tokenFor>) => (name: string, input: Record<string, unknown>) => callOperation(w.ctx, agent, name, input) as any
const isLive = (w: World, pageId: string) => (callOperation(w.ctx, w.agent, 'get_page', { page_id: pageId }) as any).page.is_live as boolean
const pendingReviews = (w: World) => w.ctx.db.select().from(reviews).where(eq(reviews.state, 'pending')).all()
const LADDER: Ladder[] = ['publisher', 'designer', 'admin']

describe('the ladder: each role inherits the one below', () => {
  it.each([
    ['publisher', { page: true, template: false, pluginSettings: false, pluginInstall: false, part: false, brand: false, settings: false }],
    ['designer', { page: true, template: true, pluginSettings: true, pluginInstall: true, part: true, brand: true, settings: false }],
    ['admin', { page: true, template: true, pluginSettings: true, pluginInstall: true, part: true, brand: true, settings: true }],
  ] as const)('%s', (role, want) => {
    const a = { role, isOperator: false }
    expect({
      page: can(a, 'page.edit') && can(a, 'page.unpublish'),
      template: can(a, 'template.edit'),
      pluginSettings: can(a, 'plugin.configure'),
      pluginInstall: can(a, 'plugin.install'),
      part: can(a, 'sitePart.edit'),
      brand: can(a, 'brand.edit'),
      settings: can(a, 'settings.manage'),
    }).toEqual(want)
  })

  it('the operator flag is above admin: every right, with any site role or none', () => {
    for (const role of ['none', 'publisher', 'designer', 'admin'] as const) {
      expect(can({ role, isOperator: true }, 'backups.manage')).toBe(true)
      expect(can({ role, isOperator: true }, 'system.read')).toBe(true)
    }
    expect(can({ role: 'admin', isOperator: false }, 'system.read')).toBe(false)
  })
})

describe('pages: every role edits and publishes in the builder, no second person', () => {
  it.each(LADDER)('%s publishes a page alone', async (role) => {
    const w = await site()
    const me = w.people[role]
    const { page } = createPage(w.ctx, me, { title: 'Spring appeal', template: 'standard' })
    applyPageOps(w.ctx, me, page.id, 0, [{ op: 'add_block', block: text('Hello') }])
    publishPage(w.ctx, me, page.id)
    await drain(w)
    expect(isLive(w, page.id)).toBe(true)
    expect(pendingReviews(w)).toEqual([])
  })

  it('a page with no address cannot be published, by anyone (one rule, the same code as the agent)', async () => {
    const w = await site()
    const { page } = createPage(w.ctx, w.admin, { title: 'Spring appeal', template: 'standard' })
    applyPageOps(w.ctx, w.admin, page.id, 0, [{ op: 'add_block', block: text('Hello') }])
    w.ctx.db.update(pages).set({ slug: '', path: '' }).where(eq(pages.id, page.id)).run()
    expect(await code(() => publishPage(w.ctx, w.admin, page.id))).toBe('validation_failed')
    expect(await code(() => publishPage(w.ctx, { ...w.admin, isOperator: true }, page.id))).toBe('validation_failed')
    await drain(w)
    expect(isLive(w, page.id)).toBe(false)
  })

  it('any address will do: a placeholder or a test-looking one publishes', async () => {
    const w = await site()
    for (const slug of ['placeholder', 'test-0b9d1b9e-6c1f-4d7e-9c55-0d3a1c2b4e5f']) {
      const { page } = createPage(w.ctx, w.people.publisher, { title: `Page ${slug}`, template: 'standard', slug })
      applyPageOps(w.ctx, w.people.publisher, page.id, 0, [{ op: 'add_block', block: text('Hello') }])
      publishPage(w.ctx, w.people.publisher, page.id)
      await drain(w)
      expect(isLive(w, page.id)).toBe(true)
    }
  })
})

describe('menu, header, footer, branding and page types: by role, people and tokens alike', () => {
  it('a publisher can draft and publish menu words; a photo tile needs a designer', async () => {
    const w = await site()
    const part = getSitePart(w.ctx, w.menuId)
    const doc = { ...(part.doc as any), items: [...((part.doc as any).items ?? []), { id: 'b_spring01', label: 'Spring', target: { type: 'url', url: '/events' }, children: [] }] }
    expect(await code(() => editSitePart(w.ctx, w.people.publisher, w.menuId, part.revision, doc))).toBe('ok')
    expect(await code(() => publishSitePart(w.ctx, w.people.publisher, w.menuId))).toBe('ok')
    await drain(w)
    const after = getSitePart(w.ctx, w.menuId)
    const tiled = structuredClone(after.doc) as any
    tiled.items[0].children = [{ id: 'b_tile0001', label: 'Tile', target: { type: 'url', url: '/tile' }, featured: true }]
    expect(await code(() => editSitePart(w.ctx, w.people.publisher, w.menuId, after.revision, tiled))).toBe('forbidden')
    expect(await code(() => editSitePart(w.ctx, w.people.designer, w.menuId, after.revision, tiled))).toBe('ok')
  })

  it('branding is editor and up', async () => {
    const w = await site()
    const b = getBrand(w.ctx)
    expect(await code(() => editBrand(w.ctx, w.people.publisher, b.revision, { ...(b.doc as any) }))).toBe('forbidden')
    expect(await code(() => editBrand(w.ctx, w.people.designer, b.revision, { ...(b.doc as any) }))).toBe('ok')
  })

  it('page types: editor and up, in the builder and through a token; a publisher is refused', async () => {
    const w = await site()
    const rules = { label: 'Landing', allowedBlocks: ['Hero', 'RichText'] }
    const mcpRules = { label: 'Landing', allowed_blocks: ['Hero', 'RichText'] }
    expect(await code(() => createTemplateDraft(w.ctx, w.people.publisher, { key: 'landing', rules: rules as never }))).toBe('forbidden')
    expect(await code(() => asAgent(w, tokenFor(w, 'publisher'))('define_page_type', { key: 'landing', rules: mcpRules, reason: REASON }))).toBe('forbidden')
    const ed = asAgent(w, tokenFor(w, 'designer'))
    expect(ed('define_page_type', { key: 'landing', rules: mcpRules, reason: REASON })).toMatchObject({ key: 'landing' })
    expect(await code(() => ed('make_page_type_live', { key: 'landing', reason: REASON }))).toBe('ok')
  })

  it('a publisher token can add a menu item', async () => {
    const w = await site()
    expect(await code(() => asAgent(w, tokenFor(w, 'publisher'))('add_menu_item', { label: 'Spring', url: '/events', reason: REASON }))).toBe('ok')
  })

  it('settings and users are admin only, for tokens too', async () => {
    const w = await site()
    for (const role of ['publisher', 'designer'] as const) {
      const call = asAgent(w, tokenFor(w, role))
      expect(await code(() => call('update_settings', { patch: { name: 'X' }, reason: REASON }))).toBe('forbidden')
      expect(await code(() => call('invite_user', { email: 'a@example.org', name: 'A', role: 'publisher', reason: REASON }))).toBe('forbidden')
    }
  })
})

describe('the assistant follows the same edit right', () => {
  it('publishers get page tasks, editors get page types and the brand', () => {
    expect(toolsFor('publisher', 'page_edit')).toContain('update_props')
    expect(toolsFor('publisher', 'new_page')).toContain('create_draft')
    expect(toolsFor('publisher', 'template')).toEqual([])
    expect(toolsFor('publisher', 'brand_design')).toEqual([])
    expect(toolsFor('designer', 'template')).toContain('set_template_rules')
    expect(toolsFor('designer', 'brand_design')).toContain('set_brand_tokens')
  })
})

describe('a publisher has full domain over pages: create, edit, unpublish, delete, restore', () => {
  async function livePage(w: Site, who: Who, title = 'Spring appeal') {
    const { page } = createPage(w.ctx, who, { title, template: 'standard' })
    applyPageOps(w.ctx, who, page.id, 0, [{ op: 'add_block', block: text('Hello') }])
    publishPage(w.ctx, who, page.id)
    await drain(w)
    return page.id
  }

  it('in the builder: unpublishes, bins anyone’s page, and restores from the bin', async () => {
    const w = await site()
    const kate = w.people.publisher
    const id = await livePage(w, kate)
    expect(await code(() => binPage(w.ctx, kate, id))).toBe('invalid_state') // live: take it offline first
    unpublishPage(w.ctx, kate, id)
    await drain(w)
    expect(isLive(w, id)).toBe(false)
    binPage(w.ctx, kate, id)
    restoreFromBin(w.ctx, kate, id)
    const theirs = createPage(w.ctx, w.editor, { title: 'Someone else', template: 'standard' }).page.id
    binPage(w.ctx, kate, theirs)
    expect(await code(() => getPage(w.ctx, theirs))).toBe('not_found')
  })

  it('through her token: unpublish_page and delete_page, the same can() as the builder', async () => {
    const w = await site()
    const kate = w.people.publisher
    const id = await livePage(w, kate)
    const call = asAgent(w, tokenFor(w, 'publisher'))
    expect(call('get_site', {}).you.can_update).toEqual(expect.arrayContaining(['pages', 'unpublish_pages', 'delete_pages']))
    // delete_page takes a live page offline then bins it (snapshot undo can put the sealed version back).
    call('delete_page', { page_id: id, reason: REASON })
    await drain(w)
    expect(await code(() => getPage(w.ctx, id))).toBe('not_found')
    const ro = createAgentToken(w.ctx, w.admin, { name: 'reader', access: 'read', ownerUserId: kate.id })
    const reader = asAgent(w, authenticateAgent(w.ctx, ro.secret, null))
    expect(await code(() => reader('unpublish_page', { page_id: w.pageId, reason: REASON }))).toBe('forbidden')
  })
})
