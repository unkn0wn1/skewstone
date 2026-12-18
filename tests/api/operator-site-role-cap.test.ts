// An operator is deliberately global "god mode": the flag, not a site role, decides what they can do, and their AI tokens
// keep those powers. So a site role set on an operator would be silently ignored. The core API refuses it instead, and
// tells the admin to clear the operator flag first. Clearing the flag first (or in the same request) is allowed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'

const OPERATOR_EMAIL = 'op-publisher@example.org'
let server: TestServer
let admin: Client
let operatorId = ''

beforeAll(async () => {
  server = await startServer()
  admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  const invited = await admin.post('/users', { email: OPERATOR_EMAIL, name: 'Op Person', role: 'none', isOperator: true })
  expect(invited.status).toBe(200)
  operatorId = invited.body.user.id
}, 60_000)

afterAll(async () => {
  await server?.stop()
})

describe('a site role on an operator', () => {
  it('is refused, with a message to clear the operator flag first', async () => {
    const change = await admin.patch('/users/' + operatorId, { role: 'publisher' })
    expect(change.status).toBe(409)
    expect(change.body.error.message).toMatch(/clear the operator flag first/i)
    const list = (await admin.get('/users')).body.items as { id: string; role: string; isOperator: boolean }[]
    expect(list.find((u) => u.id === operatorId)).toMatchObject({ role: 'none', isOperator: true })
  })

  it('cannot be cleared from the last active operator', async () => {
    const me = (await admin.get('/auth/me')).body.user
    const cleared = await admin.patch('/users/' + me.id, { isOperator: false, role: 'admin' })
    expect(cleared.status).toBe(409)
    expect(cleared.body.error.message).toMatch(/last operator/i)
  })

  it('is accepted once the operator flag is cleared, in the same request or before', async () => {
    const together = await admin.patch('/users/' + operatorId, { isOperator: false, role: 'publisher' })
    expect(together.status).toBe(200)
    const list = (await admin.get('/users')).body.items as { id: string; role: string; isOperator: boolean }[]
    expect(list.find((u) => u.id === operatorId)).toMatchObject({ role: 'publisher', isOperator: false })
    expect((await admin.patch('/users/' + operatorId, { role: 'designer' })).status).toBe(200)
  })
})
