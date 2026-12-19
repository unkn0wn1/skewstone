// Install routes for Global: operator list, admin 403, archive, system payload.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, lastEmail, PASSWORD, startServer, tokenFrom, type TestServer } from './server'

let server: TestServer
let operator: Client
let admin: Client
const ADMIN2 = 'plain-admin@example.org'

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_LOGIN_LIMIT: '1000' })
  operator = new Client(server.baseUrl)
  await operator.login(ADMIN_EMAIL, PASSWORD)
  expect((await operator.post('/users', { email: ADMIN2, name: 'Plain Admin', role: 'admin' })).status).toBe(200)
  let token = ''
  for (let i = 0; i < 100 && !token; i++) {
    await new Promise((res) => setTimeout(res, 100))
    try {
      token = tokenFrom(lastEmail(server.outbox, ADMIN2).text)
    } catch {}
  }
  admin = new Client(server.baseUrl)
  expect((await admin.post('/auth/invite/accept', { token, name: 'Plain Admin', password: PASSWORD })).status).toBe(200)
  await admin.login(ADMIN2, PASSWORD)
})

afterAll(async () => {
  await server?.stop()
})

describe('install routes', () => {
  it('lets an operator list sites and read system status, and refuses a site admin', async () => {
    const listed = await operator.get('/install/sites')
    expect(listed.status).toBe(200)
    expect(listed.body.sites.length).toBeGreaterThan(0)
    expect(listed.body.sites[0]).toEqual(expect.objectContaining({ slug: expect.any(String), status: expect.any(String) }))
    expect((await admin.get('/install/sites')).status).toBe(403)
    expect((await admin.get('/install/sites')).body.error.message).toBe('Only an operator can do that.')
    const status = await operator.get('/install/system')
    expect(status.status).toBe(200)
    expect(status.body.sites.length).toBeGreaterThan(0)
    expect((await admin.get('/install/system')).status).toBe(403)
    expect((await admin.get('/backups')).status).toBe(403)
    expect((await operator.get('/backups')).status).toBe(200)
  })

  it('archives a second site and restores it', async () => {
    const made = await operator.post('/sites', { name: 'Quay', slug: 'quay' })
    expect(made.status).toBe(201)
    const id = made.body.siteId as string
    const archived = await operator.post(`/install/sites/${id}/status`, { status: 'archived', reason: 'The owner asked to take this site offline.' })
    expect(archived.status).toBe(200)
    expect(archived.body.status).toBe('archived')
    const listed = await operator.get('/install/sites')
    expect(listed.body.sites.find((s: { id: string }) => s.id === id).status).toBe('archived')
    const switcher = await operator.get('/sites')
    expect(switcher.body.sites.map((s: { id: string }) => s.id)).not.toContain(id)
    const restored = await operator.post(`/install/sites/${id}/status`, { status: 'active', reason: 'The owner asked to put this site back.' })
    expect(restored.status).toBe(200)
    expect(restored.body.status).toBe('active')
  })
})
