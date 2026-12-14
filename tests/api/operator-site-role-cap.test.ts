// An operator whose site role is set to Publisher, then given an AI token.
// Spencer has not yet decided which of two outcomes is right, so this passes under either one:
//   A. the role change is refused for an operator, or
//   B. the token acts no higher than Publisher (owner_role publisher, and no users or agent_tokens in can_update).
// It fails on the behaviour today: the role change is accepted, and the token still reports admin with full reach.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, lastEmail, PASSWORD, startServer, tokenFrom, type TestServer } from './server'

const OPERATOR_EMAIL = 'op-publisher@example.org'
let server: TestServer
let admin: Client
let operatorId = ''

async function mcp(secret: string, name: string) {
  const res = await fetch(server.baseUrl + '/agent/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + secret },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }),
  })
  return (await res.json()) as { result: { structuredContent: { you: { owner_role: string; owner_is_operator: boolean; can_update: string[] } } } }
}

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
  admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  const invited = await admin.post('/users', { email: OPERATOR_EMAIL, name: 'Op Person', role: 'admin', isOperator: true })
  expect(invited.status).toBe(200)
  operatorId = invited.body.user.id
  let token = ''
  for (let i = 0; i < 100 && !token; i++) {
    await new Promise((r) => setTimeout(r, 100))
    try {
      token = tokenFrom(lastEmail(server.outbox, OPERATOR_EMAIL).text)
    } catch {}
  }
  const accepted = await new Client(server.baseUrl).post('/auth/invite/accept', { token, name: 'Op Person', password: PASSWORD })
  expect(accepted.status).toBe(200)
}, 60_000)

afterAll(async () => {
  await server?.stop()
})

describe('an operator whose site role is Publisher', () => {
  it('is either refused the role change, or gets AI tokens capped at Publisher', async () => {
    const change = await admin.patch('/users/' + operatorId, { role: 'publisher' })
    if (change.status >= 400) return // outcome A: the change is refused for operators
    expect(change.status).toBe(200)
    const made = await admin.post('/users/' + operatorId + '/tokens', { name: 'Operator AI' })
    expect(made.status).toBe(200)
    const you = (await mcp(made.body.secret, 'get_site')).result.structuredContent.you
    // Outcome B: the token's effective role and reach are no more than a Publisher's.
    expect(you.owner_role, 'owner_is_operator=' + you.owner_is_operator).toBe('publisher')
    expect(you.can_update).not.toContain('users')
    expect(you.can_update).not.toContain('agent_tokens')
  })
})
