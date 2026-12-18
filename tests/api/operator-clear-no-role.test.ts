// Clearing the operator flag on a person whose stored role is 'none' needs a role in the same call (REST).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'

let server: TestServer
let admin: Client
let hostId = ''

beforeAll(async () => {
  server = await startServer()
  admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  const invited = await admin.post('/users', { email: 'host-none@example.org', name: 'Host', role: 'none', isOperator: true })
  expect(invited.status).toBe(200)
  hostId = invited.body.user.id
}, 60_000)

afterAll(async () => {
  await server?.stop()
})

const host = async () => ((await admin.get('/users')).body.items as { id: string; role: string; isOperator: boolean }[]).find((u) => u.id === hostId)

describe('REST: clearing the operator flag on a person with no content role', () => {
  it('refuses the flag alone with 409 and a message to pass a role, and changes nothing', async () => {
    const r = await admin.patch('/users/' + hostId, { isOperator: false })
    expect(r.status).toBe(409)
    expect(r.body.error.message).toMatch(/Pass a role \(publisher, designer or admin\) when you clear the operator flag/)
    expect(await host()).toMatchObject({ role: 'none', isOperator: true })
  })

  it('clears the flag and sets the role together in one call', async () => {
    const r = await admin.patch('/users/' + hostId, { isOperator: false, role: 'publisher' })
    expect(r.status).toBe(200)
    expect(await host()).toMatchObject({ role: 'publisher', isOperator: false })
  })
})
