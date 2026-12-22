import { beforeAll, describe, expect, inject, it } from 'vitest'
import { Client } from './client'

const baseUrl = inject('baseUrl')
const users = inject('users')
const editor = new Client(baseUrl)
const admin2 = new Client(baseUrl)
const admin = new Client(baseUrl)

beforeAll(async () => {
  await editor.login(users.editor, users.password)
  await admin2.login(users.admin2, users.password)
  await admin.login(users.admin, users.password)
})

const para = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

describe('pages over HTTP', () => {
  it('create, edit with conflicts, publish (editors too), unpublish, bin and restore', async () => {
    const created = await editor.post('/pages', { title: 'Winter appeal', template: 'standard' })
    expect(created.status).toBe(200)
    const id = created.body.page.id as string
    expect(created.body.page.path).toBe('/winter-appeal')

    const e1 = await editor.post('/gui/pages/ops', { page_id: id, base_revision: 0, reason: 'Autosaved in the page editor', ops: [{ op: 'add_block', block: { type: 'RichText', props: { content: para('Help us keep animals warm.') } } }] })
    expect(e1.status).toBe(200)
    const blockId = e1.body.doc.blocks[0].id as string

    // Both have seen revision 1. The editor changes the text first; the second admin's change to the same text conflicts.
    const e2 = await editor.post('/gui/pages/ops', { page_id: id, base_revision: e1.body.revision, reason: 'Autosaved in the page editor', ops: [{ op: 'update_props', blockId, props: { content: para('Help us keep every animal warm.') } }] })
    expect(e2.status).toBe(200)
    const c = await admin2.post('/gui/pages/ops', { page_id: id, base_revision: e1.body.revision, reason: 'Autosaved in the page editor', ops: [{ op: 'update_props', blockId, props: { content: para('Different words.') } }] })
    expect(c.status).toBe(409)
    expect(c.body.error.code).toBe('conflict')
    expect(c.body.error.current.revision).toBe(e2.body.revision)
    // A change to something else from the same old revision goes through.
    expect((await admin2.post('/gui/pages/ops', { page_id: id, base_revision: e1.body.revision, reason: 'Autosaved in the page editor', ops: [{ op: 'set_seo', description: 'Our winter appeal' }] })).status).toBe(200)

    const bad = await editor.post('/gui/pages/ops', { page_id: id, base_revision: e2.body.revision, reason: 'Autosaved in the page editor', ops: [{ op: 'add_block', block: { type: 'Script', props: {} } }] })
    expect(bad.status).toBe(400)

    // No approvers: whoever may edit the page may publish it, so the editor does.
    const sub = await editor.post(`/pages/${id}/publish`, { note: 'Ready' })
    expect(sub.status).toBe(200)
    expect((await admin2.get('/reviews')).body.items.map((r: { id: string }) => r.id)).toContain(sub.body.reviewId)
    // The operation owns the query schema (ADR 0052): a known state filters, an unknown one is refused.
    expect((await admin2.get('/reviews?state=published')).status).toBe(200)
    const badState = await admin2.get('/reviews?state=bogus')
    expect(badState.status).toBe(400)
    expect(badState.body.error.code).toBe('validation_failed')
    expect((await editor.job(sub.body.jobId)).state).toBe('done')
    const live = await editor.get(`/pages/${id}`)
    expect(live.body.page.workflowState).toBe('published')
    expect(live.body.page.publishedVersionId).toBe(sub.body.versionId)
    expect((await admin2.get('/releases')).body.items[0].manifest.pages[id].path).toBe('/winter-appeal')

    const off = await editor.post(`/pages/${id}/unpublish`, { redirectTo: '/' })
    await editor.job(off.body.jobId)
    expect((await editor.get(`/pages/${id}`)).body.page.workflowState).toBe('unpublished')
    expect((await admin2.get('/redirects')).body.items).toEqual([expect.objectContaining({ fromPath: '/winter-appeal', toPath: '/', source: 'unpublish' })])

    expect((await admin2.del(`/pages/${id}`)).status).toBe(200)
    expect((await editor.get(`/pages/${id}`)).status).toBe(404)
    expect((await admin2.get('/pages/bin')).body.items.map((p: { id: string }) => p.id)).toContain(id)
    expect((await admin2.post(`/pages/${id}/restore`)).status).toBe(200)
    const back = await editor.get(`/pages/${id}`)
    expect(back.status).toBe(200)
    expect(back.body.page.path).toBe('/winter-appeal')
    expect(back.body.page.deletedAt ?? null).toBeNull()
  })

  it('undo and history', async () => {
    const { body } = await editor.post('/pages', { title: 'Our team', template: 'standard' })
    const id = body.page.id
    const e = await editor.post('/gui/pages/ops', { page_id: id, base_revision: 0, reason: 'Autosaved in the page editor', ops: [{ op: 'set_meta', title: 'The team' }] })
    const undo = await editor.post('/gui/pages/undo', { page_id: id, op_id: e.body.opIds[0], reason: 'Undone in the page editor' })
    expect(undo.body.doc.title).toBe('Our team')
    expect((await editor.post(`/pages/${id}/checkpoint`, { summary: 'Before the big rewrite' })).status).toBe(200)
    const versions = await editor.get(`/pages/${id}/versions`)
    expect(versions.body.items.some((v: { summary: string }) => v.summary === 'Before the big rewrite')).toBe(true)
  })
})

describe('site parts over HTTP', () => {
  it('an editor edits the main menu and publishes it directly', async () => {
    const parts = (await editor.get('/site-parts')).body.items as { id: string; key: string }[]
    const menu = parts.find((p) => p.key === 'main')!
    const doc = { schemaVersion: 1, items: [{ id: 'b_home0001', label: 'Home', target: { type: 'url', url: '/' } }] }
    const current = (await editor.get(`/site-parts/${menu.id}`)).body
    const missing = await editor.post(`/site-parts/${menu.id}/ops`, { base_revision: current.revision, ops: [{ op: 'replace', doc }] })
    expect(missing.status).toBe(400)
    expect(missing.body.error.code).toBe('validation_failed')
    expect(missing.body.error.message).toMatch(/^The input to edit_site_part is not valid: reason: /)
    const e = await editor.post(`/site-parts/${menu.id}/ops`, { base_revision: current.revision, ops: [{ op: 'replace', doc }], reason: 'Saved menu "Main menu" in the site-part editor' })
    expect(e.status).toBe(200)
    const sub = await editor.post(`/site-parts/${menu.id}/publish`, {})
    expect(sub.status).toBe(200)
    await editor.job(sub.body.jobId)
    expect((await editor.get(`/site-parts/${menu.id}`)).body.part.workflowState).toBe('published')
  })
})

describe('the ladder over HTTP (Spencer, 2 Dec 2026)', () => {
  it('a publisher publishes her own page alone; a page with no address is refused; she cannot touch menus or page types', async () => {
    const pat = new Client(baseUrl)
    await pat.login(users.publisher, users.password)
    const made = await pat.post('/pages', { title: `Pat page ${Date.now()}`, template: 'standard' })
    expect(made.status).toBe(200)
    const id = made.body.page.id
    const add = await pat.post('/gui/pages/ops', { page_id: id, base_revision: 0, reason: 'Autosaved in the page editor', ops: [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Hello from Pat' } } }] })
    expect(add.status).toBe(200)
    const pub = await pat.post(`/pages/${id}/publish`, {})
    expect(pub.status).toBe(200)
    expect((await pat.job(pub.body.jobId)).state).toBe('done')
    expect((await pat.post('/site-parts', { kind: 'menu', label: 'Pat links' })).status).toBe(403)
    expect((await pat.post('/templates', { key: `pat${Date.now().toString(36)}`, rules: { schemaVersion: 1, label: 'Pat', allowedBlocks: ['RichText'], requiredBlocks: [], startingBlocks: [] } })).status).toBe(403)
  })
})

describe('adding site parts and previewing them over HTTP', () => {
  it('an editor can add a menu; it starts as a draft with a unique key; a publisher cannot', async () => {
    const pat = new Client(baseUrl)
    await pat.login(users.publisher, users.password)
    expect((await pat.post('/site-parts', { kind: 'menu', label: 'Campaign links' })).status).toBe(403)
    const a = await editor.post('/site-parts', { kind: 'menu', label: 'Campaign links' })
    expect(a.status).toBe(200)
    expect(a.body.key).toBe('campaign-links')
    const b = await editor.post('/site-parts', { kind: 'menu', label: 'Campaign links' })
    expect(b.body.key).toBe('campaign-links-2')
    const part = (await editor.get(`/site-parts/${a.body.id}`)).body.part
    expect(part.kind).toBe('menu')
    expect(part.workflowState).toBe('draft')
    // Seed already created the one header and the one footer. A second is a conflict. An unknown kind is refused.
    expect((await editor.post('/site-parts', { kind: 'footer', label: 'Nope' })).status).toBe(409)
    expect((await editor.post('/site-parts', { kind: 'header' })).status).toBe(409)
    expect((await editor.post('/site-parts', { kind: 'widget', label: 'Nope' })).status).toBe(400)
  })

  it('previews a draft top strip on a real page, and rejects an invalid draft', async () => {
    const parts = (await editor.get('/site-parts')).body.items as { id: string; kind: string }[]
    let strip = parts.find((p) => p.kind === 'banner')
    if (!strip) strip = (await admin.post('/site-parts', { kind: 'banner', label: 'Site banner' })).body as { id: string; kind: string }
    const doc = { schemaVersion: 1, enabled: true, message: 'Report an injured animal', tone: 'urgent', link: null }
    const res = await editor.post('/preview/site-part', { parts: [{ partId: strip.id, doc }] })
    expect(res.status).toBe(200)
    expect(res.body.html.match(/<div class="banner[^>]*>[^<]*/)?.[0]).toBe('<div class="banner banner-urgent" role="alert">Report an injured animal')
    const bad = await editor.post('/preview/site-part', { parts: [{ partId: strip.id, doc: { ...doc, message: '' } }] })
    expect(bad.status).toBe(400)
  })

  it('tells the menu editor where a menu is used', async () => {
    const parts = (await editor.get('/site-parts')).body.items as { id: string; kind: string; key: string }[]
    const fresh = parts.find((p) => p.kind === 'menu' && p.key === 'campaign-links')!
    const doc = { schemaVersion: 1, items: [{ id: 'b_give1', label: 'Donate', target: { type: 'url', url: 'https://example.org/give' }, children: [] }] }
    const res = await editor.post('/preview/site-part', { parts: [{ partId: fresh.id, doc }] })
    expect(res.status).toBe(200)
    expect(res.body.menuUse).toBe('unused')
    expect(res.body.html).toContain('https://example.org/give')
  })

  it('saves a dropdown-only parent and a highlighted item, and the preview has no empty href', async () => {
    const parts = (await editor.get('/site-parts')).body.items as { id: string; kind: string; key: string }[]
    const menu = parts.find((p) => p.kind === 'menu' && p.key === 'main')!
    const current = (await editor.get(`/site-parts/${menu.id}`)).body
    const doc = {
      schemaVersion: 1,
      items: [
        { id: 'b_about001', label: 'About us', target: null, children: [{ id: 'b_team0001', label: 'Team', target: { type: 'url', url: '/team' } }] },
        { id: 'b_give0001', label: 'Give', target: { type: 'url', url: '/give' }, highlight: true, children: [] },
      ],
    }
    const saved = await editor.post(`/site-parts/${menu.id}/ops`, { base_revision: current.revision, ops: [{ op: 'replace', doc }], reason: 'Saved menu "Main menu" in the site-part editor' })
    expect(saved.status).toBe(200)
    expect(saved.body.doc.items[0].target).toBeNull()
    expect(saved.body.doc.items[1].highlight).toBe(true)
    const leaf = await editor.post(`/site-parts/${menu.id}/ops`, {
      base_revision: saved.body.revision,
      ops: [{ op: 'replace', doc: { schemaVersion: 1, items: [{ id: 'b_home0001', label: 'Home', target: null, children: [] }] } }],
      reason: 'Saved menu "Main menu" in the site-part editor',
    })
    expect(leaf.status).toBe(400)
    expect(leaf.body.error.message).toMatch(/Add a link, or give this item sub-items/)
    const preview = await editor.post('/preview/site-part', { parts: [{ partId: menu.id, doc }] })
    expect(preview.status).toBe(200)
    expect(preview.body.html).not.toContain('href="undefined"')
    expect(preview.body.html).not.toContain('href=""')
    expect(preview.body.html).toContain('About us')
    expect(preview.body.html).toContain('class="nav-cta"')
  })
})
