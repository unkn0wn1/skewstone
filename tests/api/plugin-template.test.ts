// validate_plugin over HTTP, with a package that uses the 0.3.1 template forms.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rowIndexFiles } from '../fixtures/row-index-plugin'
import { Client } from './client'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'

let server: TestServer
let secret = ''

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
  const admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  const minted = await admin.post('/agent/tokens', { name: 'Plugin draft', access: 'draft' })
  if (minted.status !== 200) throw new Error(`token: ${minted.status} ${JSON.stringify(minted.body)}`)
  secret = minted.body.secret as string
}, 120_000)

afterAll(async () => {
  await server?.stop()
})

describe('validate_plugin', () => {
  it('accepts a package that uses a plain link, presence sections, several classes and an enum default', async () => {
    const res = await fetch(`${server.baseUrl}/agent/v1/manage/plugins/validate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ files: rowIndexFiles() }),
    })
    const body = await res.json() as { ok?: boolean; pluginId?: string; blocks?: string[]; issues?: unknown }
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ ok: true, pluginId: 'row-index', blocks: ['row-index/Index'] })
  })
})
