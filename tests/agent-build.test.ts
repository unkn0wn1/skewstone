// Phase 5: build several pages (and menu entries) in one change.
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { media } from '../server/db/schema'
import { richTextFromParagraphs } from '../shared/richtext'
import { PUBLISH_ALL, code, drain, world, type World, callOperation } from './agent-helpers'
import { IMG } from './helpers'
import { publishPage } from '../server/services/publish-now'

const REASON = 'Owner asked for an About area'
const call = (w: World, name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any
const text = (s: string) => ({ type: 'RichText', props: { content: richTextFromParagraphs([s]) } })
const ABOUT = [
  { ref: 'about', title: 'About us', page_type: 'standard', menu: { label: 'About' }, sections: [text('Who we are.')] },
  { title: 'Our team', page_type: 'standard', parent_ref: 'about', menu: { label: 'Our team', under_label: 'About' } },
]

describe('create_pages', () => {
  it('creates nested pages and menu entries as one draft change that publishes together', async () => {
    const w = await world(PUBLISH_ALL)
    const r = call(w, 'create_pages', { pages: ABOUT, reason: REASON })
    expect(r.result.pages_created.map((p: any) => p.path)).toEqual(['/about-us', '/about-us/our-team'])
    expect(r.result.menus_edited).toEqual(['main'])
    expect(r.if_you_publish.outcome).toBe('goes_live')
    const menu = call(w, 'get_site_part', { kind: 'menu' })
    const json = JSON.stringify(menu)
    expect(json).toContain('About')
    expect(json).toContain('Our team')
    expect(call(w, 'get_page', { path: '/about-us' }).page).toMatchObject({ is_live: false })
  })

  it('is all or nothing: a bad page later in the list creates nothing', async () => {
    const w = await world(PUBLISH_ALL)
    const pages = [...ABOUT, { title: 'Give', page_type: 'standard', sections: [{ type: 'Hero', props: { heading: 'No photo' } }] }]
    expect(await code(() => call(w, 'create_pages', { pages, reason: REASON }))).toBe('validation_failed')
    expect(await code(() => call(w, 'get_page', { path: '/about-us' }))).toBe('not_found')
    const missingParent = [{ title: 'Child', page_type: 'standard', parent_ref: 'nope' }]
    expect(await code(() => call(w, 'create_pages', { pages: missingParent, reason: REASON }))).toBe('validation_failed')
    const badMenu = [{ title: 'Lost', page_type: 'standard', menu: { under_label: 'Nowhere' } }]
    expect(await code(() => call(w, 'create_pages', { pages: badMenu, reason: REASON }))).toBe('not_found')
    expect(await code(() => call(w, 'get_page', { path: '/lost' }))).toBe('not_found')
  })

  it('builds several pages in one change and publishes them together: no page-count limit, and the suggestion to confirm is only a hint', async () => {
    const w = await world()
    const r = call(w, 'create_pages', { pages: ABOUT, reason: REASON })
    expect(r.if_you_publish.outcome).toBe('goes_live')
    expect(r.result.note ?? JSON.stringify(r)).toMatch(/not enforced/)
    call(w, 'publish_change', { change_id: r.change.id })
    await drain(w)
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(true)
    expect(call(w, 'get_page', { path: '/about-us/our-team' }).page.is_live).toBe(true)
  })

  it('a deny rule on create_page still stops a build before anything is made', async () => {
    const w = await world([{ label: 'No new pages', actions: ['create_page'], result: 'deny' }])
    expect(await code(() => call(w, 'create_pages', { pages: ABOUT, reason: REASON }))).toBe('rule_denied')
    expect(await code(() => call(w, 'get_page', { path: '/about-us' }))).toBe('not_found')
  })
})

describe('create_pages errors', () => {
  it('says which page and section is wrong, in input terms', async () => {
    const w = await world(PUBLISH_ALL)
    const e: any = await (async () => {
      try {
        call(w, 'create_pages', { pages: [{ title: 'Fine', page_type: 'standard' }, { title: 'Broken', page_type: 'standard', sections: [text('ok'), { type: 'Hero', props: { heading: 'No photo' } }] }], reason: REASON })
      } catch (x) {
        return x
      }
    })()
    expect(e.code).toBe('validation_failed')
    expect(e.message).toMatch(/^Page 2 \("Broken"\) \(pages\.1\.sections\.1\.props\.image\)/)
    expect(e.fields[0].path).toBe('pages.1.sections.1.props.image')
    expect(await code(() => call(w, 'get_page', { path: '/fine' }))).toBe('not_found')
  })
})

describe('page types as an agent sees them', () => {
  it('lists every section type a page type allows, donation forms and embeds included, and every page type as creatable', async () => {
    const w = await world()
    const types = call(w, 'list_page_types', {}).page_types
    const campaign = types.find((t: any) => t.key === 'campaign')
    expect(campaign.allowed_section_types).toContain('DonationEmbed')
    expect(campaign.required_section_types).toContain('DonationEmbed')
    for (const t of types) {
      expect(t, t.key).not.toHaveProperty('agent_can_create')
      expect(t, t.key).not.toHaveProperty('agent_note')
    }
  })
})

describe('undoing a build', () => {
  const big = (undo: boolean): unknown[] => (undo ? [] : [{ label: 'No undo', actions: ['undo_change'], result: 'deny' }])
  async function built(undo: boolean) {
    const w = await world(big(undo))
    const r = call(w, 'create_pages', { pages: ABOUT, reason: REASON })
    call(w, 'publish_change', { change_id: r.change.id })
    await drain(w)
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(true)
    return { w, changeId: r.change.id as string }
  }

  it('an agent undoes its own build: the menu goes back and its new pages go offline', async () => {
    const { w, changeId } = await built(true)
    const u = await call(w, 'undo_change', { change_id: changeId, reason: 'Owner changed their mind' })
    expect(u.result.pages_taken_offline).toEqual(['Our team', 'About us'])
    await drain(w)
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(false)
    expect(call(w, 'get_page', { path: '/about-us/our-team' }).page.is_live).toBe(false)
    expect(JSON.stringify(call(w, 'get_site_part', { kind: 'menu' }))).not.toContain('Our team')
    expect(call(w, 'get_change', { change_id: changeId }).change.status).toBe('undone')
  })

  it('with a deny rule on undo_change, the agent is refused and nothing changes; an admin can still undo it', async () => {
    const { adminUndoChange, listAllChanges } = await import('../server/services/agent/admin')
    const { w, changeId } = await built(false)
    const before = listAllChanges(w.ctx, w.admin, { limit: 50 }).length
    const refused: any = await (async () => { try { await call(w, 'undo_change', { change_id: changeId, reason: REASON }) } catch (e) { return e } })()
    expect(refused.code).toBe('rule_denied')
    expect(listAllChanges(w.ctx, w.admin, { limit: 50 })).toHaveLength(before)
    expect(JSON.stringify(call(w, 'get_site_part', { kind: 'menu' }))).toContain('Our team')
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(true)

    const u = await adminUndoChange(w.ctx, w.admin, changeId, 'Not wanted after all')
    expect(u.pagesTakenOffline).toEqual(['Our team', 'About us'])
    await drain(w)
    expect(listAllChanges(w.ctx, w.admin, { limit: 10 }).find((c) => c.id === changeId)!.status).toBe('undone')
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(false)
    expect(call(w, 'get_page', { path: '/about-us/our-team' }).page.is_live).toBe(false)
    expect(JSON.stringify(call(w, 'get_site_part', { kind: 'menu' }))).not.toContain('Our team')
  })

  it('an agent cannot take offline a page a person has published since, or a page another token made', async () => {
    const { w, changeId } = await built(true)
    const { addToken } = await import('./agent-helpers')
    const other = addToken(w, { name: 'Other bot', access: 'draft', rules: [] })
    expect(await code(() => callOperation(w.ctx, other.agent, 'undo_change', { change_id: changeId, reason: REASON }))).toBe('not_found')

    const { applyPageOps } = await import('../server/services/pages')
    const page = call(w, 'get_page', { path: '/about-us' }).page
    applyPageOps(w.ctx, w.editor, page.page_id, (await import('../server/services/pages')).getPage(w.ctx, page.page_id).revision, [{ op: 'set_seo', description: 'Edited by a person' }])
    const sub = publishPage(w.ctx, w.admin2, page.page_id)
    await drain(w)
    expect(await code(() => call(w, 'undo_change', { change_id: changeId, reason: REASON }))).toBe('conflict')
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(true)
  })

  it('an agent undo of a change that only created a page takes it offline without an undo change', async () => {
    const w = await world()
    const r = call(w, 'create_pages', { pages: [{ title: 'Solo', page_type: 'standard' }], reason: REASON })
    call(w, 'publish_change', { change_id: r.change.id })
    await drain(w)
    const u = await call(w, 'undo_change', { change_id: r.change.id, reason: 'Owner changed their mind' })
    expect(u.result).toMatchObject({ undone: true, pages_taken_offline: ['Solo'] })
    await drain(w)
    expect(call(w, 'get_page', { path: '/solo' }).page.is_live).toBe(false)
    expect(call(w, 'get_change', { change_id: r.change.id }).change.status).toBe('undone')
  })

  it('an admin undo of a change that only created pages needs no undo change', async () => {
    const { adminUndoChange } = await import('../server/services/agent/admin')
    const w = await world([{ label: 'No undo', actions: ['undo_change'], result: 'deny' }])
    const r = call(w, 'create_pages', { pages: [{ title: 'Solo', page_type: 'standard' }], reason: REASON })
    call(w, 'publish_change', { change_id: r.change.id })
    await drain(w)
    const u = await adminUndoChange(w.ctx, w.admin, r.change.id, 'Not wanted after all')
    expect(u.undoChangeId).toBeNull()
    await drain(w)
    expect(call(w, 'get_page', { path: '/solo' }).page.is_live).toBe(false)
    expect(call(w, 'get_change', { change_id: r.change.id }).change.status).toBe('undone')
  })
})

describe('publishing a whole change', () => {
  it('publishes every page and part of a change in one step, and there is no approve step to call', async () => {
    const adminModule = await import('../server/services/agent/admin')
    expect((adminModule as Record<string, unknown>).approveWholeChange).toBeUndefined()
    const w = await world()
    const r = call(w, 'create_pages', { pages: ABOUT, reason: REASON })
    const sent = call(w, 'publish_change', { change_id: r.change.id })
    expect(sent.change.status).toBe('publishing')
    await drain(w)
    expect(call(w, 'get_change', { change_id: r.change.id }).change.status).toBe('published')
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(true)
    expect(await code(() => call(w, 'publish_change', { change_id: r.change.id }))).toBe('invalid_state')
  })

  it('is all or nothing: a page with a problem to fix stops the whole change, and nothing goes live', async () => {
    const { applyPageOps, getPage } = await import('../server/services/pages')
    const w = await world()
    const r = call(w, 'create_pages', { pages: ABOUT, reason: REASON })
    const about = call(w, 'get_page', { path: '/about-us' }).page
    w.ctx.db.update(media).set({ alt: null }).where(eq(media.id, IMG.media)).run()
    applyPageOps(w.ctx, w.admin, about.page_id, getPage(w.ctx, about.page_id).revision, [
      { op: 'add_block', block: { type: 'Hero', props: { heading: 'No alt text', image: { media: IMG.media } } } },
    ])
    expect(await code(() => call(w, 'publish_change', { change_id: r.change.id }))).toBe('validation_failed')
    expect(call(w, 'get_change', { change_id: r.change.id }).change.status).toBe('open')
    expect(call(w, 'get_page', { path: '/about-us' }).page.is_live).toBe(false)
    expect(call(w, 'get_page', { path: '/about-us/our-team' }).page.is_live).toBe(false)
  })
})

describe('discarding and undoing nested pages', () => {
  const tree = [
    { ref: 'a', title: 'Parent', page_type: 'standard', sections: [text('The parent.')] },
    { ref: 'b', title: 'Child', page_type: 'standard', parent_ref: 'a', sections: [text('The child.')] },
    { title: 'Grandchild', page_type: 'standard', parent_ref: 'b', sections: [text('The grandchild.')] },
  ]

  async function missing(w: World, path: string) {
    expect(await code(() => call(w, 'get_page', { path }))).toBe('not_found')
  }

  it('discards a parent and its child, and three levels of nesting', async () => {
    const w = await world()
    const pair = call(w, 'create_pages', { pages: tree.slice(0, 2), reason: REASON })
    call(w, 'discard_change', { change_id: pair.change.id, reason: REASON })
    for (const page of pair.result.pages_created) await missing(w, page.path)

    const deep = call(w, 'create_pages', { pages: tree, reason: REASON })
    call(w, 'discard_change', { change_id: deep.change.id, reason: REASON })
    for (const page of deep.result.pages_created) await missing(w, page.path)
  })

  it('discards a build whose menu linked to the new pages', async () => {
    const w = await world()
    const r = call(w, 'create_pages', { pages: ABOUT, reason: REASON })
    call(w, 'discard_change', { change_id: r.change.id, reason: REASON })
    expect(JSON.stringify(call(w, 'get_site_part', { kind: 'menu' }))).not.toContain('Our team')
    await missing(w, '/about-us')
    await missing(w, '/about-us/our-team')
  })

  it('removes the inner page first when the parent was created afterwards', async () => {
    const w = await world()
    const child = call(w, 'create_page', { title: 'Child', page_type: 'standard', reason: REASON })
    const parent = call(w, 'create_page', { title: 'Parent', page_type: 'standard', change_id: child.change.id, reason: REASON })
    const moved = call(w, 'set_page_details', { page_id: child.result.page_id, parent_id: parent.result.page_id, change_id: child.change.id, reason: REASON })
    call(w, 'discard_change', { change_id: child.change.id, reason: REASON })
    await missing(w, moved.result.path)
    await missing(w, parent.result.path)
  })

  it('leaves a parent in place when a later change put a page inside it', async () => {
    const w = await world()
    const first = call(w, 'create_pages', { pages: tree.slice(0, 2), reason: REASON })
    const child = first.result.pages_created[1]
    const extra = call(w, 'create_page', { title: 'Grandchild', page_type: 'standard', reason: REASON })
    call(w, 'set_page_details', { page_id: extra.result.page_id, parent_id: child.page_id, change_id: extra.change.id, reason: REASON })
    expect(await code(() => call(w, 'discard_change', { change_id: first.change.id, reason: REASON }))).toBe('invalid_state')
    expect(call(w, 'get_page', { page_id: child.page_id }).page.title).toBe('Child')
    expect(call(w, 'get_change', { change_id: first.change.id }).change.status).toBe('open')
  })

  it('undoes a published parent and child, and three levels, inner pages first', async () => {
    const pairWorld = await world()
    const pair = call(pairWorld, 'create_pages', { pages: tree.slice(0, 2), reason: REASON })
    call(pairWorld, 'publish_change', { change_id: pair.change.id, reason: REASON })
    await drain(pairWorld)
    const pairUndo = await call(pairWorld, 'undo_change', { change_id: pair.change.id, reason: REASON })
    expect(pairUndo.result.pages_taken_offline).toEqual(['Child', 'Parent'])
    await drain(pairWorld)
    for (const page of pair.result.pages_created) expect(call(pairWorld, 'get_page', { path: page.path }).page.is_live).toBe(false)

    const deepWorld = await world()
    const deep = call(deepWorld, 'create_pages', { pages: tree, reason: REASON })
    call(deepWorld, 'publish_change', { change_id: deep.change.id, reason: REASON })
    await drain(deepWorld)
    const deepUndo = await call(deepWorld, 'undo_change', { change_id: deep.change.id, reason: REASON })
    expect(deepUndo.result.pages_taken_offline).toEqual(['Grandchild', 'Child', 'Parent'])
    await drain(deepWorld)
    for (const page of deep.result.pages_created) expect(call(deepWorld, 'get_page', { path: page.path }).page.is_live).toBe(false)
  })
})
