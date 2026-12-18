import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { can, type Action, type Role } from '../../shared/roles'
import { acceptedRoutes } from '../../server/services/agent/rest-routes'
import { definedOperation } from '../../server/services/ops/registry'
import { Client } from './client'
import { acceptInvite, inviteToHarbour, startMultisite, type Multisite } from './multisite-fixture'
import { ADMIN_EMAIL, PASSWORD, lastEmail, startServer, tokenFrom, type TestServer } from './server'

const TOKEN_MESSAGE = 'API tokens use the /agent door, not /api/v1.'

let server: TestServer
let admin: Client
let publisher: Client
let editor: Client
let secret = ''
let pageId = ''
let sitePartId = ''

function sessionCookie(client: Client): string {
  return (client as unknown as { cookie: string }).cookie
}

function actionOf(name: string): Action {
  const op = definedOperation(name)
  if (!op || op.right.kind !== 'ladder') throw new Error(`${name} has no ladder right`)
  return op.right.action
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

async function json(res: Response): Promise<{ status: number; body: { error?: { code?: string; message?: string }; site?: { name?: string }; items?: unknown } }> {
  return { status: res.status, body: (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } }
}

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
  admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  publisher = await invite('router-pub@example.org', 'Pat', 'publisher')
  editor = await invite('router-ed@example.org', 'Asha', 'designer')
  const minted = await admin.post('/agent/tokens', { name: 'Router', access: 'draft' })
  if (minted.status !== 200) throw new Error(`token: ${minted.status} ${JSON.stringify(minted.body)}`)
  secret = minted.body.secret as string
  const created = await publisher.post('/pages', { title: 'Router page', template: 'standard' })
  if (created.status !== 200) throw new Error(`page: ${created.status} ${JSON.stringify(created.body)}`)
  pageId = created.body.page.id as string
  const parts = await editor.get('/site-parts')
  if (parts.status !== 200) throw new Error(`site parts: ${parts.status} ${JSON.stringify(parts.body)}`)
  sitePartId = (parts.body.items as { id: string }[])[0]!.id
}, 120_000)

afterAll(async () => {
  await server?.stop()
})

describe('auth follows the door', () => {
  it('refuses a session cookie on an agent operation and still serves the document', async () => {
    const refused = await json(await fetch(`${server.baseUrl}/agent/v1/site`, { headers: { cookie: sessionCookie(admin) } }))
    expect(refused.status).toBe(401)
    expect(refused.body.site).toBeUndefined()
    const doc = await json(await fetch(`${server.baseUrl}/agent/v1/openapi.json`, { headers: { cookie: sessionCookie(admin) } }))
    expect(doc.status).toBe(200)
  })

  it('refuses a bearer token on /api/v1, hand-written and generated, even with a session cookie', async () => {
    const headers = { authorization: `Bearer ${secret}`, origin: server.baseUrl }
    const pages = await json(await fetch(`${server.baseUrl}/api/v1/pages`, { headers }))
    const generated = await json(await fetch(`${server.baseUrl}/api/v1/gui/pages/ops`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' }))
    const withCookie = await json(await fetch(`${server.baseUrl}/api/v1/pages`, { headers: { ...headers, cookie: sessionCookie(admin) } }))
    for (const res of [pages, generated, withCookie]) {
      expect(res.status).toBe(401)
      expect(res.body.error).toEqual({ code: 'unauthenticated', message: TOKEN_MESSAGE })
    }
  })

  it('leaves the health probe open to a bearer token', async () => {
    const health = await json(await fetch(`${server.baseUrl}/api/v1/health`, { headers: { authorization: `Bearer ${secret}` } }))
    expect(health.status).toBe(200)
    expect(health.body).toEqual({ ok: true })
  })

  it('refuses a generated write whose Origin is missing or foreign', async () => {
    const cookie = sessionCookie(publisher)
    const missing = await json(await fetch(`${server.baseUrl}/api/v1/gui/pages/ops`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' }))
    const evil = await json(
      await fetch(`${server.baseUrl}/api/v1/gui/pages/ops`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json', origin: 'https://evil.example' },
        body: '{}',
      }),
    )
    expect(missing.status).toBe(403)
    expect(missing.body.error?.code).toBe('csrf')
    expect(evil.status).toBe(403)
    expect(evil.body.error?.code).toBe('csrf')
  })
})

describe('each door serves only its operations', () => {
  it('hides gui-only page ops from a token and runs them for a session', async () => {
    const headers = { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }
    const get = await json(await fetch(`${server.baseUrl}/agent/v1/gui/pages/ops?page_id=${pageId}&since=0`, { headers }))
    const post = await json(await fetch(`${server.baseUrl}/agent/v1/gui/pages/ops`, { method: 'POST', headers, body: '{}' }))
    expect(get.status).toBe(404)
    expect(post.status).toBe(404)
    expect(get.body.error?.message).toMatch(/no operation/)

    const listed = await publisher.get(`/gui/pages/ops?page_id=${pageId}&since=0`)
    expect(listed.status).toBe(200)
    expect(Array.isArray(listed.body.items)).toBe(true)
    const applied = await publisher.post('/gui/pages/ops', {
      page_id: pageId,
      base_revision: 0,
      ops: [{ op: 'set_meta', title: 'Router page' }],
      reason: 'Autosaved in the page editor',
    })
    expect(applied.status).toBe(200)
    expect(applied.body.revision).toBe(1)
  })

  it('hides import_media from a session and still runs it for a token', async () => {
    const gui = await publisher.post('/media/imports', { url: 'https://example.org/a.jpg', reason: 'The owner sent this photo.' })
    expect(gui.status).toBe(404)
    expect(gui.body.error.message).toBe('There is no such API route.')
    const agent = await json(
      await fetch(`${server.baseUrl}/agent/v1/media/imports`, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: '{}',
      }),
    )
    expect(agent.status).toBe(400)
    expect(agent.body.error?.code).toBe('validation_failed')
  })

  it('answers the wrong method with the shared validation error', async () => {
    const wrong = await fetch(`${server.baseUrl}/api/v1/manage/media/delete`, { headers: { cookie: sessionCookie(editor), origin: server.baseUrl } })
    expect(wrong.status).toBe(400)
    expect(wrong.headers.get('allow')).toBe('GET, POST')
    const body = (await wrong.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe('validation_failed')
    expect(body.error.message).toContain('/api/v1/openapi.json')
    expect(body.error.message).not.toContain('/agent/v1')
  })

  it('answers a method a file does not implement with JSON, not the HTML app', async () => {
    const cookie = sessionCookie(publisher)
    for (const [method, path] of [
      ['POST', '/api/v1/media/imports'],
      ['PUT', '/api/v1/media/med_missing'],
    ] as const) {
      const res = await fetch(`${server.baseUrl}${path}`, {
        method,
        headers: { cookie, origin: server.baseUrl, 'content-type': 'application/json' },
        body: '{}',
      })
      const text = await res.text()
      expect(res.headers.get('content-type'), text.slice(0, 80)).toMatch(/application\/json/)
      expect(text).not.toMatch(/<html/i)
      expect([404, 405]).toContain(res.status)
      const body = JSON.parse(text) as { error: { code: string } }
      expect(['not_found', 'validation_failed']).toContain(body.error.code)
    }
  })

  it('serves the gui OpenAPI document to a signed-in session', async () => {
    const anon = await json(await fetch(`${server.baseUrl}/api/v1/openapi.json`))
    expect(anon.status).toBe(401)
    expect(anon.body.error?.code).toBe('unauthenticated')
    const doc = await publisher.get<{ paths: Record<string, Record<string, { operationId: string }>>; servers: { url: string }[]; components: { securitySchemes?: unknown } }>('/openapi.json')
    expect(doc.status).toBe(200)
    expect(doc.body.servers).toEqual([{ url: '/api/v1' }])
    expect(doc.body.components.securitySchemes).toBeUndefined()
    const ids = Object.values(doc.body.paths).flatMap((methods) => Object.values(methods).map((op) => op.operationId)).sort()
    expect(ids).toEqual(acceptedRoutes('gui').map((route) => route.name).sort())
  })
})

describe('roles through the generated routes', () => {
  const people: { role: Role; client: () => Client }[] = [
    { role: 'publisher', client: () => publisher },
    { role: 'designer', client: () => editor },
  ]

  const specimens: { name: string; run: (client: Client) => Promise<{ status: number; body: { error?: { code?: string } } }> }[] = [
    { name: 'list_page_ops', run: (client) => client.get(`/gui/pages/ops?page_id=${pageId}&since=0`) },
    {
      name: 'apply_page_ops',
      run: (client) => client.post('/gui/pages/ops', { page_id: 'pg_missing', base_revision: 0, ops: [{ op: 'set_meta', title: 'Missing' }], reason: 'Autosaved in the page editor' }),
    },
    { name: 'set_alt_text', run: (client) => client.post('/media/med_missing/alt', { alt: 'A brown dog.', reason: 'Set the alt text.' }) },
    { name: 'delete_media', run: (client) => client.post('/manage/media/delete', { media_id: 'med_missing', reason: 'Bin the unused photo.' }) },
    {
      name: 'edit_site_part',
      run: (client) => client.post(`/site-parts/${sitePartId}/ops`, {
        base_revision: 0,
        ops: [{ op: 'replace', doc: { schemaVersion: 1, items: [] } }],
        reason: 'Saved the menu in the site-part editor',
      }),
    },
  ]

  it('agrees with can() for each right the served ops declare', async () => {
    for (const spec of specimens) {
      const action = actionOf(spec.name)
      for (const person of people) {
        const res = await spec.run(person.client())
        const allowed = can({ role: person.role, isOperator: false }, action)
        expect(res.status, `${person.role} ${spec.name}`).not.toBe(500)
        if (allowed) expect(res.status, `${person.role} ${spec.name}`).not.toBe(403)
        else {
          expect(res.status, `${person.role} ${spec.name}`).toBe(403)
          expect(res.body.error?.code).toBe('forbidden')
        }
      }
    }
  })
})

describe('site-scoped generated routes', () => {
  let multi: Multisite

  beforeAll(async () => {
    multi = await startMultisite({ SITEBUILDER_AGENT_GATEWAY: '1' })
  }, 120_000)

  afterAll(async () => {
    await multi?.server.stop()
  })

  it('reaches the other site on both doors, and an unknown slug is 404 before auth', async () => {
    const invited = await inviteToHarbour(multi, 'harbour-router@example.org', 'publisher')
    expect((await acceptInvite(multi, invited.token)).status).toBe(200)
    const pub = new Client(multi.server.baseUrl)
    await pub.login('harbour-router@example.org', PASSWORD)
    const created = await pub.post('/s/harbour/pages', { title: 'Harbour page', template: 'standard' })
    expect(created.status).toBe(200)
    const id = created.body.page.id as string
    const applied = await pub.post('/s/harbour/gui/pages/ops', {
      page_id: id,
      base_revision: 0,
      ops: [{ op: 'set_meta', title: 'Harbour title' }],
      reason: 'Autosaved in the page editor',
    })
    expect(applied.status).toBe(200)
    const listed = await pub.get(`/s/harbour/gui/pages/ops?page_id=${id}&since=0`)
    expect(listed.status).toBe(200)
    expect(listed.body.items.length).toBeGreaterThan(0)

    const minted = await multi.op.post('/s/harbour/agent/tokens', { name: 'Harbour', access: 'draft' })
    expect(minted.status).toBe(200)
    const site = await json(await fetch(`${multi.server.baseUrl}/agent/s/harbour/v1/site`, { headers: { authorization: `Bearer ${minted.body.secret}` } }))
    expect(site.status).toBe(200)
    expect(site.body.site?.name).toBe('Harbour')

    const unknownApi = await json(await fetch(`${multi.server.baseUrl}/api/v1/s/no-such-site/gui/pages/ops`))
    expect(unknownApi.status).toBe(404)
    expect(unknownApi.body.error?.message).toBe('That site was not found.')
    const unknownAgent = await json(await fetch(`${multi.server.baseUrl}/agent/s/no-such-site/v1/site`, { headers: { authorization: `Bearer ${minted.body.secret}` } }))
    expect(unknownAgent.status).toBe(404)
    expect(unknownAgent.body.error?.message).toBe('That site was not found.')
  })
})
