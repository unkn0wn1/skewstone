import sharp from 'sharp'
import { beforeAll, describe, expect, inject, it } from 'vitest'
import { SOUL_CHAR_LIMIT } from '../../shared/soul'
import { Client } from './client'

const baseUrl = inject('baseUrl')
const users = inject('users')
const editor = new Client(baseUrl)
const admin2 = new Client(baseUrl)
const publisher = new Client(baseUrl)
const admin = new Client(baseUrl)

beforeAll(async () => {
  await editor.login(users.editor, users.password)
  await admin2.login(users.admin2, users.password)
  await publisher.login(users.publisher, users.password)
  await admin.login(users.admin, users.password)
})

describe('settings, secrets, redirects, memory, system', () => {
  it('settings are admin only and validated', async () => {
    expect((await editor.get('/settings')).status).toBe(403)
    const bad = await admin.patch('/settings', { tracking: { ga4: 'UA-123' } })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields[0].path).toBe('tracking.ga4')
    const ok = await admin.patch('/settings', { tracking: { ga4: 'G-ABC123XYZ' }, workflow: { selfApproval: false } })
    expect(ok.status).toBe(200)
    expect(ok.body.settings.tracking.ga4).toBe('G-ABC123XYZ')
    expect('workflow' in ok.body.settings).toBe(false)
    const ai = await admin.patch('/settings', { ai: { provider: 'openai', model: 'gpt-4o', monthlyCapPence: 1500, sessionCapPence: 100, requestCapPence: 25, enabled: false } })
    expect(ai.status).toBe(200)
    expect(ai.body.settings.ai).toMatchObject({ provider: 'openai', model: 'gpt-4o', monthlyCapPence: 1500, enabled: false })
    const restored = await admin.patch('/settings', { ai: { provider: 'xai', model: 'grok-4', monthlyCapPence: 2000, sessionCapPence: 200, requestCapPence: 50, enabled: false } })
    expect(restored.status).toBe(200)
  })

  it('personality is admin only and stays inside the character limit', async () => {
    expect((await editor.get('/settings/soul')).status).toBe(403)
    expect((await editor.put('/settings/soul', { text: 'no' })).status).toBe(403)
    const first = await admin.get('/settings/soul')
    expect(first.status).toBe(200)
    expect(first.body.isDefault).toBe(true)
    expect(first.body.strippedLength).toBeLessThan(first.body.limit)
    expect(first.body.text).toContain('Write in plain English, with British spelling.')
    const custom = await admin.put('/settings/soul', { text: 'Warm and brief.\n\nWrite in plain English, with British spelling.' })
    expect(custom.status).toBe(200)
    expect(custom.body.isDefault).toBe(false)
    const again = await admin.get('/settings/soul')
    expect(again.body.isDefault).toBe(false)
    expect(again.body.text).toBe(custom.body.text)
    const reset = await admin.put('/settings/soul', { text: first.body.text })
    expect(reset.status).toBe(200)
    expect(reset.body.isDefault).toBe(true)
    const refused = await admin.put('/settings/soul', { text: 'a'.repeat(SOUL_CHAR_LIMIT + 1) })
    expect(refused.status).toBe(400)
    expect(refused.body.error.code).toBe('validation_failed')
    expect(refused.body.error.message).toContain(SOUL_CHAR_LIMIT.toLocaleString('en-GB'))
    expect(refused.body.error.message).toContain(String(SOUL_CHAR_LIMIT + 1))
    const after = await admin.get('/settings/soul')
    expect(after.body.isDefault).toBe(true)
    expect(after.body.text).toBe(first.body.text)
  })

  it('lets an admin test the assistant connection, but not an editor, and never returns the key', async () => {
    expect((await editor.post('/settings/ai/test', {})).status).toBe(403)
    const settings = await admin.get('/settings')
    expect(settings.status).toBe(200)
    expect(JSON.stringify(settings.body)).not.toContain('not-a-real-key')
    expect(settings.body.xaiOauth).toEqual({ enabled: false, connected: false, account: null })
    expect((await admin.post('/settings/ai/xai/start', {})).status).toBe(404)
    expect((await editor.post('/settings/ai/xai/start', {})).status).toBe(404)
  })

  it('secrets are write-only', async () => {
    expect((await editor.put('/settings/secrets/ai_api_key', { value: 'x' })).status).toBe(403)
    expect((await admin.put('/settings/secrets/ai_api_key', { value: 'not-a-real-key' })).status).toBe(200)
    const s = await admin.get('/settings')
    expect(s.body.secretsSet.ai_api_key).toBe(true)
    expect(JSON.stringify(s.body)).not.toContain('not-a-real-key')
  })

  it('Google Workspace is how v1 sends mail; SMTP passwords are not accepted', async () => {
    expect((await admin.put('/settings/secrets/smtp_password', { value: 'an-app-password' })).status).toBe(404)
    expect((await editor.post('/settings/mail/google/start', {})).status).toBe(403)
    expect((await admin.post('/settings/mail/google/start', {})).status).toBe(503)
    const secret = await admin.put('/settings/secrets/google_oauth_client_secret', { value: 'fake-client-secret' })
    expect(secret.status).toBe(200)
    const patched = await admin.patch('/settings', { mail: { googleClientId: '123.apps.googleusercontent.com', from: 'noreply@example.org' } })
    expect(patched.status).toBe(200)
    expect(patched.body.mail.from).toBe('noreply@example.org')
    expect(patched.body.mail.googleConnected).toBe(false)
    expect(JSON.stringify(patched.body)).not.toContain('fake-client-secret')
    const start = await admin.post('/settings/mail/google/start', {})
    expect(start.status).toBe(200)
    expect(start.body.url).toContain('accounts.google.com')
    expect(start.body.url).toContain('gmail.send')
    const test = await admin.post('/settings/mail/test', { to: users.admin })
    expect(test.status).toBe(200)
    expect(test.body.to).toBe(users.admin)
  })

  it('redirects', async () => {
    const r = await admin2.post('/redirects', { fromPath: '/old-donate', toPath: '/donate' })
    expect(r.status).toBe(200)
    expect((await admin2.post('/redirects', { fromPath: '/donate', toPath: '/old-donate' })).status).toBe(400)
    expect((await editor.post('/redirects', { fromPath: '/x', toPath: '/y' })).status).toBe(403)
    expect((await admin2.del(`/redirects/${r.body.id}`)).status).toBe(200)
  })

  it('memory', async () => {
    expect((await editor.post('/memory', { scope: 'site', text: 'We are a rescue.' })).status).toBe(403)
    const site = await admin.post('/memory', { scope: 'site', text: "Always say 'rescue', never 'shelter'." })
    const mine = await editor.post('/memory', { scope: 'user', text: 'Short headlines please.' })
    const list = (await editor.get('/memory')).body.items.map((m: { id: string }) => m.id)
    expect(list).toEqual(expect.arrayContaining([site.body.entry.id, mine.body.entry.id]))
    expect((await admin2.get('/memory')).body.items.map((m: { id: string }) => m.id)).not.toContain(mine.body.entry.id)
    expect((await admin2.del(`/memory/${mine.body.entry.id}`)).status).toBe(404)
  })

  it('system status is for operators', async () => {
    expect((await admin2.get('/system')).status).toBe(403)
    const s = await admin.get('/system')
    expect(s.status).toBe(200)
    expect(s.body.version).toMatch(/^\d+\.\d+\.\d+/)
    expect(s.body.sites[0].databaseBytes).toBeGreaterThan(0)
    expect(s.body.databasePath).toBeTruthy()
  })

  it('audit log records what happened', async () => {
    const a = await admin.get('/audit?pageSize=100')
    const actions = a.body.items.map((e: { action: string }) => e.action)
    expect(actions).toEqual(expect.arrayContaining(['auth.login', 'settings.updated', 'secret.updated']))
  })
})

describe('media over HTTP', () => {
  it('uploads, makes renditions, serves them to signed-in users, and refuses non-images', async () => {
    const png = await sharp({ create: { width: 800, height: 500, channels: 3, background: '#3a7' } }).png().toBuffer()
    const missing = new FormData()
    missing.append('file', new Blob([png], { type: 'image/png' }), 'field.png')
    const refused = await editor.req('POST', '/media', undefined, { form: missing })
    expect(refused.status).toBe(400)
    expect(refused.body.error.code).toBe('validation_failed')
    expect(refused.body.error.fields).toEqual([expect.objectContaining({ path: 'reason' })])

    const form = new FormData()
    form.append('file', new Blob([png], { type: 'image/png' }), 'field.png')
    form.append('reason', 'Uploaded field.png in the media library')
    form.append('alt', 'A green field')
    form.append('focal', JSON.stringify({ x: 25, y: 40 }))
    const up = await editor.req('POST', '/media', undefined, { form })
    expect(up.status).toBe(200)
    const mediaId = up.body.results[0].media.media_id as string
    const end = Date.now() + 20_000
    let item = await editor.get(`/media/${mediaId}`)
    while (item.body.media.status === 'processing' && Date.now() <= end) {
      await new Promise((resolve) => setTimeout(resolve, 150))
      item = await editor.get(`/media/${mediaId}`)
    }
    expect(item.body.media.status).toBe('ready')
    expect(item.body.media.alt).toBe('A green field')
    expect(item.body.media.focalX).toBe(Math.min(item.body.media.width, Math.round((item.body.media.width * 25) / 100)))
    expect(item.body.media.focalY).toBe(Math.min(item.body.media.height, Math.round((item.body.media.height * 40) / 100)))
    const name = item.body.renditions.find((n: string) => n.endsWith('-640.webp'))
    const file = await editor.get(`/media/${mediaId}/files/${name}`)
    expect(file.status).toBe(200)
    expect((await sharp(Buffer.from(file.body as ArrayBuffer)).metadata()).width).toBe(640)
    expect((await new Client(baseUrl).get(`/media/${mediaId}/files/${name}`)).status).toBe(401)
    expect((await editor.get(`/media/${mediaId}/files/..%2F..%2Fsitebuilder.db`)).status).toBe(404)

    const fake = new FormData()
    fake.append('file', new Blob([Buffer.from('<?php echo 1; ?>')], { type: 'image/png' }), 'shell.png')
    fake.append('reason', 'Uploaded shell.png in the media library')
    const bad = await editor.req('POST', '/media', undefined, { form: fake })
    expect(bad.status).toBe(200)
    expect(bad.body.failed).toBe(1)
    expect(bad.body.results[0].status).toBe('failed')
    expect(bad.body.results[0].error).toMatch(/JPEG|image|supported/i)

    expect((await editor.post(`/media/${mediaId}/alt`, { alt: 'A greener field', reason: 'Saved alt text in the media library' })).body.media.alt).toBe('A greener field')
  })
})

describe('assistant sessions over HTTP', () => {
  it('starts, says the model is not on yet, and cancels', async () => {
    const status = await editor.get('/ai/status')
    expect(status.status).toBe(200)
    expect(status.body.enabled).toBe(false)
    expect(status.body.available).toBe(false)
    expect(status.body.reason).toBe('off')
    expect(status.body.message).toMatch(/isn't switched on yet/)

    const page = (await editor.post('/pages', { title: 'News', template: 'standard' })).body.page
    const s = await editor.post('/ai/sessions', { taskType: 'page_edit', targetId: page.id })
    expect(s.status).toBe(200)
    const again = await editor.post('/ai/sessions', { taskType: 'page_edit', targetId: page.id })
    expect(again.body.session.id).toBe(s.body.session.id)
    const history = await editor.get(`/ai/sessions/${s.body.session.id}`)
    expect(history.status).toBe(200)
    expect(history.body.messages).toEqual([])
    const m = await editor.post(`/ai/sessions/${s.body.session.id}/messages`, { text: 'hello' })
    expect(m.status).toBe(503)
    expect(m.body.error.code).toBe('ai_unavailable')
    expect((await admin2.post(`/ai/sessions/${s.body.session.id}/cancel`)).status).toBe(404)
    expect((await editor.post(`/ai/sessions/${s.body.session.id}/cancel`)).body.session.state).toBe('ended')
    expect((await publisher.post('/ai/sessions', { taskType: 'brand_design', targetId: 'brd_x' })).status).toBe(403)
  })
})


describe('brand pack over HTTP', () => {
  it('lets an editor change the menu look and colours, and forbids a publisher', async () => {
    const current = await editor.get('/brand')
    expect(current.status).toBe(200)
    expect(current.body.doc.menuStyle).toBe('simple')
    const reason = 'Saved the brand in Brand and Design'
    expect((await publisher.post('/manage/brand/replace', { base_revision: current.body.revision, doc: current.body.doc, reason })).status).toBe(403)
    const doc = { ...current.body.doc, menuStyle: 'hamburger', tokens: { ...current.body.doc.tokens, accent: '#113399' } }
    const saved = await editor.post('/manage/brand/replace', { base_revision: current.body.revision, doc, reason })
    expect(saved.status).toBe(200)
    expect(saved.body.doc.menuStyle).toBe('hamburger')
    const sub = await editor.post('/brand/submit', { note: 'New look' })
    expect(sub.status).toBe(200)
    expect((await editor.get('/brand')).body.pack.workflowState).toBe('approved')
  })
})


describe('page types over HTTP', () => {
  it('lets an admin (or an editor) change rules and forbids a publisher', async () => {
    const list = await admin.get('/templates')
    expect(list.status).toBe(200)
    const campaign = list.body.items.find((t: { key: string }) => t.key === 'campaign')
    expect(campaign).toBeTruthy()
    const current = await admin.get(`/templates/${campaign.id}`)
    expect(current.status).toBe(200)
    expect(current.body.doc.requiredBlocks).toContain('DonationEmbed')
    expect((await publisher.post(`/templates/${campaign.id}/ops`, { baseRevision: current.body.revision, ops: [{ op: 'replace', doc: current.body.doc }] })).status).toBe(403)
    const doc = { ...current.body.doc, requiredBlocks: ['Hero'] }
    const saved = await admin.post(`/templates/${campaign.id}/ops`, { baseRevision: current.body.revision, ops: [{ op: 'replace', doc }] })
    expect(saved.status).toBe(200)
    expect(saved.body.doc.requiredBlocks).toEqual(['Hero'])
    const sub = await admin.post(`/templates/${campaign.id}/submit`, { note: 'Relax the campaign rules' })
    expect(sub.status).toBe(200)
    expect((await admin.get(`/templates/${campaign.id}`)).body.template.workflowState).toBe('approved')
    const created = await admin.post('/templates', { key: 'briefing', rules: { label: 'Briefing', allowedBlocks: ['RichText'] } })
    expect(created.status).toBe(200)
    expect((await publisher.post('/templates', { key: 'other', rules: { label: 'Other', allowedBlocks: ['RichText'] } })).status).toBe(403)
  })
})
