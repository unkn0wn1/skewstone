// replace_brand and edit_brand on the generated doors: a session on /api/v1, a draft token on /agent/v1.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, PASSWORD, lastEmail, startServer, tokenFrom, type TestServer } from './server'

const REASON = 'Saved the brand in Brand and Design'

let server: TestServer
let admin: Client
let editor: Client
let publisher: Client
let secret = ''

async function agent(path: string, body: unknown, token = secret) {
  const res = await fetch(`${server.baseUrl}/agent/v1${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as { revision?: number; doc?: { customCss?: string }; error?: { code?: string; message?: string; current?: { revision: number; doc: { customCss?: string } } } } }
}

async function invite(email: string, name: string, role: 'publisher' | 'designer'): Promise<Client> {
  const sent = await admin.post('/users', { email, name, role })
  if (sent.status !== 200) throw new Error(`invite ${email}: ${sent.status} ${JSON.stringify(sent.body)}`)
  let token = ''
  for (let i = 0; i < 50 && !token; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    try {
      token = tokenFrom(lastEmail(server.outbox, email).text)
    } catch {
      token = ''
    }
  }
  if (!token) throw new Error(`no invite email for ${email}`)
  const accepted = await new Client(server.baseUrl).post('/auth/invite/accept', { token, name, password: PASSWORD })
  if (accepted.status !== 200) throw new Error(`accept ${email}: ${accepted.status}`)
  const client = new Client(server.baseUrl)
  await client.login(email, PASSWORD)
  return client
}

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
  admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  editor = await invite('brand-ed@example.org', 'Asha', 'designer')
  publisher = await invite('brand-pub@example.org', 'Pat', 'publisher')
  const minted = await admin.post('/agent/tokens', { name: 'Brand draft', access: 'draft' })
  if (minted.status !== 200) throw new Error(`token: ${minted.status} ${JSON.stringify(minted.body)}`)
  secret = minted.body.secret as string
}, 120_000)

afterAll(async () => {
  await server?.stop()
})

describe('replace_brand over HTTP', () => {
  it('saves a snake_case document for a session and for a draft token', async () => {
    const current = await editor.get('/brand')
    expect(current.status).toBe(200)
    const doc = { ...current.body.doc, customCss: 'a.session-brand { color: blue; }' }
    const session = await editor.post('/manage/brand/replace', { base_revision: current.body.revision, doc, reason: REASON })
    expect(session.status).toBe(200)
    expect(session.body.doc.customCss).toBe(doc.customCss)
    expect(session.body.revision).toBe(current.body.revision + 1)

    const next = { ...session.body.doc, customCss: 'a.token-brand { color: green; }' }
    const token = await agent('/manage/brand/replace', { base_revision: session.body.revision, doc: next, reason: REASON })
    expect(token.status).toBe(200)
    expect(token.body.doc?.customCss).toBe(next.customCss)
    expect((await editor.get('/brand')).body.doc.customCss).toBe(next.customCss)
  })

  it('refuses camelCase and a missing reason', async () => {
    const current = await editor.get('/brand')
    const doc = { ...current.body.doc, customCss: 'a.refused { color: red; }' }
    const camel = await editor.post('/manage/brand/replace', { baseRevision: current.body.revision, doc, reason: REASON })
    const missing = await agent('/manage/brand/replace', { base_revision: current.body.revision, doc })
    expect(camel.status).toBe(400)
    expect(camel.body.error.code).toBe('validation_failed')
    expect(missing.status).toBe(400)
    expect(missing.body.error?.code).toBe('validation_failed')
    expect(missing.body.error?.message).toMatch(/^The input to replace_brand is not valid: reason: /)
    expect((await editor.get('/brand')).body.revision).toBe(current.body.revision)
  })

  it('conflicts on a stale base and returns the current draft', async () => {
    const current = await editor.get('/brand')
    const saved = await admin.post('/manage/brand/replace', {
      base_revision: current.body.revision,
      doc: { ...current.body.doc, customCss: 'a.admin-brand { color: navy; }' },
      reason: REASON,
    })
    expect(saved.status).toBe(200)
    const stale = await editor.post('/manage/brand/replace', {
      base_revision: current.body.revision,
      doc: { ...current.body.doc, customCss: 'a.editor-brand { color: red; }' },
      reason: REASON,
    })
    expect(stale.status).toBe(409)
    expect(stale.body.error.code).toBe('conflict')
    expect(stale.body.error.current.revision).toBe(saved.body.revision)
    expect(stale.body.error.current.doc.customCss).toBe('a.admin-brand { color: navy; }')
    const ahead = await editor.post('/manage/brand/replace', {
      base_revision: saved.body.revision + 4,
      doc: saved.body.doc,
      reason: REASON,
    })
    expect(ahead.status).toBe(409)
    expect(ahead.body.error.code).toBe('conflict')
    expect(ahead.body.error.current.revision).toBe(saved.body.revision)
  })

  it('refuses a role without brand.edit', async () => {
    const current = await editor.get('/brand')
    const refused = await publisher.post('/manage/brand/replace', {
      base_revision: current.body.revision,
      doc: current.body.doc,
      reason: REASON,
    })
    expect(refused.status).toBe(403)
    expect(refused.body.error.code).toBe('forbidden')
    expect((await editor.get('/brand')).body.revision).toBe(current.body.revision)
  })
})

describe('edit_brand over HTTP', () => {
  it('sets and unsets for a session and for a draft token', async () => {
    const session = await editor.post('/manage/brand/edit', { set: { customCss: 'a.edit-session { color: teal; }' }, reason: REASON })
    expect(session.status).toBe(200)
    expect(session.body.doc.customCss).toBe('a.edit-session { color: teal; }')
    expect(session.body.next_steps).toMatch(/publish_brand/)
    const cleared = await editor.post('/manage/brand/edit', { unset: ['customCss'], reason: REASON })
    expect(cleared.status).toBe(200)
    expect(cleared.body.doc.customCss).toBeUndefined()

    const token = await agent('/manage/brand/edit', { set: { customCss: 'a.edit-token { color: olive; }' }, reason: REASON })
    expect(token.status).toBe(200)
    expect(token.body.doc?.customCss).toBe('a.edit-token { color: olive; }')
    const unset = await agent('/manage/brand/edit', { unset: ['customCss'], reason: REASON })
    expect(unset.status).toBe(200)
    expect(unset.body.doc?.customCss).toBeUndefined()
    expect((await editor.get('/brand')).body.doc.customCss).toBeUndefined()
  })
})
