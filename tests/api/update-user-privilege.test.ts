// The same refusal over real HTTP: builder PATCH, agent REST and MCP.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, lastEmail, PASSWORD, startServer, tokenFrom, type TestServer } from './server'

const REASON = 'The owner asked for this change.'
const MANAGE = { code: 'forbidden', message: 'You may not manage users.' }

let server: TestServer
let operator: Client
let operatorSecret = ''
const people: Record<'publisher' | 'designer' | 'admin' | 'sam', { client: Client; id: string; secret: string }> = {} as never

const agent = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
  fetch(`${server.baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${init.token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
const json = async (r: Response) => ({ status: r.status, body: (await r.json()) as { error?: { code?: string; message?: string }; result?: { isError?: boolean; structuredContent?: { error?: { code?: string; message?: string } } }; user?: { id: string; role?: string; status?: string; isOperator?: boolean }; items?: { id: string; email: string; role: string; status: string; isOperator: boolean }[]; secret?: string; token?: { id: string } } })

async function mint(ownerId: string, name: string) {
  const minted = await operator.post('/agent/tokens', { name, access: 'draft', ownerUserId: ownerId })
  expect(minted.status, name).toBe(200)
  return minted.body.secret as string
}

async function accept(email: string, name: string, role: 'publisher' | 'designer' | 'admin') {
  expect((await operator.post('/users', { email, name, role })).status).toBe(200)
  let token = ''
  for (let i = 0; i < 100 && !token; i++) {
    await new Promise((r) => setTimeout(r, 100))
    try {
      token = tokenFrom(lastEmail(server.outbox, email).text)
    } catch {}
  }
  expect(token, email).not.toBe('')
  const client = new Client(server.baseUrl)
  expect((await client.post('/auth/invite/accept', { token, name, password: PASSWORD })).status).toBe(200)
  await client.login(email, PASSWORD)
  const me = (await client.get('/auth/me')).body.user as { id: string }
  return { client, id: me.id, secret: await mint(me.id, `${name} AI`) }
}

function row(items: { id: string; role: string; status: string; isOperator: boolean }[], id: string) {
  return items.find((u) => u.id === id)
}

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
  operator = new Client(server.baseUrl)
  await operator.login(ADMIN_EMAIL, PASSWORD)
  const own = await operator.post('/agent/tokens', { name: 'Operator AI', access: 'draft' })
  expect(own.status).toBe(200)
  operatorSecret = own.body.secret
  people.publisher = await accept('pat@example.org', 'Pat', 'publisher')
  people.designer = await accept('asha@example.org', 'Asha', 'designer')
  people.admin = await accept('priya@example.org', 'Priya', 'admin')
  people.sam = await accept('sam@example.org', 'Sam', 'designer')
}, 120_000)

afterAll(async () => {
  await server?.stop()
})

describe('update_user over HTTP', () => {
  for (const role of ['publisher', 'designer'] as const) {
    it(`${role} is refused on MCP, REST and the builder, and nobody changes`, async () => {
      const who = people[role]
      const attacks = [
        { user_id: who.id, role: 'admin' as const },
        { user_id: people.sam.id, role: 'publisher' as const },
        { user_id: people.sam.id, status: 'deactivated' as const },
      ]
      // A fresh token per attempt. Three blocked calls pause a token, and the next call would be agent_paused.
      for (const [i, attack] of attacks.entries()) {
        const secret = await mint(who.id, `${role} attempt ${i}`)
        const before = (await operator.get('/users')).body.items
        const mcp = await json(await agent('/agent/mcp', { method: 'POST', token: secret, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'call_tool', arguments: { name: 'update_user', arguments: { ...attack, reason: REASON } } } } }))
        expect(mcp.status).toBe(200)
        expect(mcp.body.result?.isError).toBe(true)
        expect(mcp.body.result?.structuredContent?.error).toMatchObject(MANAGE)

        const rest = await json(await agent('/agent/v1/manage/users/update', { method: 'POST', token: secret, body: { ...attack, reason: REASON } }))
        expect(rest.status).toBe(403)
        expect(rest.body.error).toMatchObject(MANAGE)

        const gui = await who.client.patch(`/users/${attack.user_id}`, attack.role ? { role: attack.role } : { status: attack.status })
        expect(gui.status).toBe(403)
        expect(gui.body.error).toEqual(MANAGE)

        expect((await operator.get('/users')).body.items).toEqual(before)
      }
    })
  }

  it('a plain admin can change a role and deactivate, and an operator can grant the flag', async () => {
    const demote = await json(await agent('/agent/v1/manage/users/update', { method: 'POST', token: people.admin.secret, body: { user_id: people.sam.id, role: 'publisher', reason: REASON } }))
    expect(demote.status).toBe(200)
    expect(row((await operator.get('/users')).body.items!, people.sam.id)?.role).toBe('publisher')

    const off = await people.admin.client.patch(`/users/${people.sam.id}`, { status: 'deactivated' })
    expect(off.status).toBe(200)
    expect(row((await operator.get('/users')).body.items!, people.sam.id)?.status).toBe('deactivated')
    const on = await people.admin.client.patch(`/users/${people.sam.id}`, { status: 'active', role: 'designer' })
    expect(on.status).toBe(200)
    expect(row((await operator.get('/users')).body.items!, people.sam.id)).toMatchObject({ role: 'designer', status: 'active' })

    const grant = await json(await agent('/agent/mcp', { method: 'POST', token: operatorSecret, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'update_user', arguments: { user_id: people.sam.id, is_operator: true, reason: REASON } } } }))
    expect(grant.status).toBe(200)
    expect(grant.body.result?.isError).toBeFalsy()
    expect(row((await operator.get('/users')).body.items!, people.sam.id)?.isOperator).toBe(true)
    expect((await operator.patch(`/users/${people.sam.id}`, { isOperator: false })).status).toBe(200)
    expect(row((await operator.get('/users')).body.items!, people.sam.id)?.isOperator).toBe(false)
  })

  it('a publisher token gets forbidden for an unknown user id, over MCP and REST', async () => {
    const secret = await mint(people.publisher.id, 'Publisher unknown')
    const attack = { user_id: 'usr_00000000000000000000000000', role: 'designer' as const, reason: REASON }
    const mcp = await json(await agent('/agent/mcp', { method: 'POST', token: secret, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'update_user', arguments: attack } } }))
    expect(mcp.status).toBe(200)
    expect(mcp.body.result?.isError).toBe(true)
    expect(mcp.body.result?.structuredContent?.error).toMatchObject(MANAGE)
    const rest = await json(await agent('/agent/v1/manage/users/update', { method: 'POST', token: secret, body: attack }))
    expect(rest.status).toBe(403)
    expect(rest.body.error).toMatchObject(MANAGE)
  })

  it('invite and update_token on someone else stay refused for a publisher', async () => {
    const secret = await mint(people.publisher.id, 'Publisher checks')
    const invite = await json(await agent('/agent/v1/manage/users/invite', { method: 'POST', token: secret, body: { email: 'extra@example.org', name: 'Extra', role: 'admin', reason: REASON } }))
    expect(invite.status).toBe(403)
    expect(invite.body.error?.code).toBe('forbidden')
    const gui = await people.publisher.client.post('/users', { email: 'extra@example.org', name: 'Extra', role: 'admin' })
    expect(gui.status).toBe(403)
    expect(gui.body.error).toEqual(invite.body.error && { code: invite.body.error.code, message: invite.body.error.message })
    const listedUsers = (await operator.get('/users')).body.items as { email: string }[]
    expect(listedUsers.some((u) => u.email === 'extra@example.org')).toBe(false)

    const listed = await operator.get('/agent/tokens')
    const opToken = (listed.body.tokens as { id: string; name: string }[]).find((t) => t.name === 'Operator AI')!
    const paused = await json(await agent('/agent/v1/manage/tokens/update', { method: 'POST', token: secret, body: { token_id: opToken.id, status: 'paused', reason: REASON } }))
    expect(paused.status).toBe(403)
    expect(paused.body.error?.code).toBe('forbidden')
    const again = await operator.get('/agent/tokens')
    expect((again.body.tokens as { id: string; status: string }[]).find((t) => t.id === opToken.id)?.status).toBe('active')
  })
})
