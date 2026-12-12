// Official MCP client SDK against the built server (Streamable HTTP).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { OPERATIONS, inputJsonSchema } from '../../server/services/agent/operations'
import { Client as ApiClient } from './client'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'

const PREVIEW_ORIGIN = 'https://preview.example.org'
const REASON = 'MCP contract test: the owner asked for this change.'

let server: TestServer
let admin: ApiClient
let adminSecret = ''
let publisherSecret = ''
let pageId = ''
let pagePath = ''

function mcpUrl(tools = 'all') {
  return new URL(`${server.baseUrl}/agent/mcp?tools=${tools}`)
}

async function connect(secret: string, tools = 'all') {
  const client = new Client({ name: 'skewstone-mcp-contract', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(mcpUrl(tools), {
    requestInit: { headers: { authorization: `Bearer ${secret}` } },
  })
  await client.connect(transport)
  return { client, transport }
}

async function untilPublished(secret: string, changeId: string) {
  for (let i = 0; i < 60; i++) {
    const { client, transport } = await connect(secret)
    try {
      const result = await client.callTool({ name: 'get_change', arguments: { change_id: changeId } })
      const body = result.structuredContent as { change?: { status?: string } }
      if (body?.change?.status === 'published') return body
    } finally {
      await client.close()
      await transport.close()
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`change ${changeId} did not publish`)
}

/** Property names under JSON Schema `properties` must be snake_case (nested included). Schema keywords are ignored. */
function assertSnakeCaseKeys(value: unknown, path: string, failures: string[]) {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) assertSnakeCaseKeys(item, `${path}[${i}]`, failures)
    return
  }
  const obj = value as Record<string, unknown>
  if (obj.properties && typeof obj.properties === 'object' && !Array.isArray(obj.properties)) {
    for (const prop of Object.keys(obj.properties as object)) {
      if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(prop) && !prop.startsWith('$')) {
        failures.push(`${path}.properties.${prop}`)
      }
      assertSnakeCaseKeys((obj.properties as Record<string, unknown>)[prop], `${path}.properties.${prop}`, failures)
    }
  }
  for (const [key, child] of Object.entries(obj)) {
    if (key === 'properties') continue
    assertSnakeCaseKeys(child, `${path}.${key}`, failures)
  }
}

beforeAll(async () => {
  server = await startServer({
    SITEBUILDER_AGENT_GATEWAY: '1',
    SITEBUILDER_PREVIEW_ORIGIN: PREVIEW_ORIGIN,
  })
  admin = new ApiClient(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)

  const page = await admin.post('/pages', { title: 'MCP Contract', template: 'standard' })
  expect(page.status).toBe(200)
  pageId = page.body.page.id
  pagePath = page.body.page.path
  const ops = await admin.post(`/pages/${pageId}/ops`, {
    baseRevision: 0,
    ops: [
      {
        op: 'add_block',
        block: {
          type: 'RichText',
          props: {
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello contract world.' }] }],
            },
          },
        },
      },
    ],
  })
  expect(ops.status).toBe(200)
  const pub = await admin.post(`/pages/${pageId}/publish`, {})
  expect(pub.status).toBe(200)
  expect((await admin.job(pub.body.jobId)).state).toBe('done')

  expect((await admin.patch('/settings', { previewLinks: { enabled: true } })).status).toBe(200)

  const adminTok = await admin.post('/agent/tokens', { name: 'MCP contract admin', access: 'draft' })
  expect(adminTok.status).toBe(200)
  adminSecret = adminTok.body.secret

  const agent = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
    fetch(`${server.baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${init.token ?? adminSecret}`,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  const invited = await agent('/agent/v1/manage/users/invite', {
    method: 'POST',
    body: {
      email: 'mcp-pub@example.org',
      name: 'MCP Publisher',
      role: 'publisher',
      active: true,
      reason: REASON,
    },
  })
  expect(invited.status).toBe(200)
  const invitedBody = (await invited.json()) as { user: { id: string } }
  const minted = await agent('/agent/v1/manage/tokens/create', {
    method: 'POST',
    body: { name: 'MCP publisher token', owner_user_id: invitedBody.user.id, reason: REASON },
  })
  expect(minted.status).toBe(200)
  publisherSecret = ((await minted.json()) as { secret: string }).secret
}, 120_000)

afterAll(async () => {
  await server?.stop()
})

describe('MCP contract over Streamable HTTP', () => {
  it('tools/list with tools=all is role-filtered: admin sees manage ops, publisher does not', async () => {
    const { client: adminClient, transport: adminTransport } = await connect(adminSecret, 'all')
    const { client: pubClient, transport: pubTransport } = await connect(publisherSecret, 'all')
    try {
      const adminListed = await adminClient.listTools()
      const adminNames = adminListed.tools.map((t) => t.name).sort()
      const expected = OPERATIONS.map((o) => o.name).sort()
      expect(adminNames).toEqual(expected)
      expect(adminNames).toContain('update_settings')
      expect(adminNames).toContain('invite_user')
      expect(adminNames).toContain('admin_undo_change')
      expect(adminNames).toContain('get_soul')
      expect(adminNames).toContain('approve_soul_proposal')
      expect(adminNames).toContain('approve_media_crop')
      expect(adminNames).toContain('suggest_media_alt')
      expect(adminNames).toContain('suggest_media_alt_batch')
      expect(adminNames).toContain('list_domains')
      expect(adminNames).toContain('change_domain')
      expect(adminNames).toContain('list_notifications')
      expect(adminNames).toContain('agent_presets')
      expect(adminNames).toContain('list_agent_audit')
      expect(adminNames).not.toContain('load_tools')

      const pubListed = await pubClient.listTools()
      const pubNames = new Set(pubListed.tools.map((t) => t.name))
      expect(pubNames.has('get_site')).toBe(true)
      expect(pubNames.has('edit_text')).toBe(true)
      expect(pubNames.has('update_settings')).toBe(false)
      expect(pubNames.has('invite_user')).toBe(false)
      expect(pubNames.has('admin_undo_change')).toBe(false)
      expect(pubNames.has('get_soul')).toBe(false)
      expect(pubNames.has('approve_soul_proposal')).toBe(false)
      expect(pubNames.has('approve_media_crop')).toBe(true)
      expect(pubNames.has('suggest_media_alt')).toBe(true)
      expect(pubNames.has('suggest_media_alt_batch')).toBe(true)
      expect(pubNames.has('list_domains')).toBe(false)
      expect(pubNames.has('change_domain')).toBe(false)
      expect(pubNames.has('list_notifications')).toBe(true)
      expect(pubNames.has('agent_presets')).toBe(false)
      expect(pubNames.has('list_agent_audit')).toBe(false)
      expect(pubNames.has('load_tools')).toBe(false)
    } finally {
      await adminClient.close()
      await adminTransport.close()
      await pubClient.close()
      await pubTransport.close()
    }
  })

  it('every listed tool has a valid JSON Schema that matches its zod schema, snake_case fields, and a validating example', () => {
    const byName = new Map(OPERATIONS.map((o) => [o.name, o]))
    const casingFailures: string[] = []
    for (const o of OPERATIONS) {
      const fromZod = inputJsonSchema(o)
      expect(fromZod.type, o.name).toBe('object')
      assertSnakeCaseKeys(fromZod, o.name, casingFailures)
      const parsed = o.input.safeParse(o.doc.example.input)
      expect(parsed.success, `${o.name} example: ${parsed.success ? '' : parsed.error.message}`).toBe(true)
    }
    expect(casingFailures, casingFailures.join(', ')).toEqual([])
    expect(byName.size).toBe(OPERATIONS.length)
  })

  it('list_ops is role-filtered; a publisher cannot call an admin-only tool', async () => {
    const { client: adminClient, transport: adminTransport } = await connect(adminSecret)
    const { client: pubClient, transport: pubTransport } = await connect(publisherSecret)
    try {
      const adminOps = await adminClient.callTool({ name: 'list_ops', arguments: {} })
      const pubOps = await pubClient.callTool({ name: 'list_ops', arguments: {} })
      expect(adminOps.isError).toBeFalsy()
      expect(pubOps.isError).toBeFalsy()
      const adminNames = new Set((adminOps.structuredContent as { ops: { name: string }[] }).ops.map((o) => o.name))
      const pubNames = new Set((pubOps.structuredContent as { ops: { name: string }[] }).ops.map((o) => o.name))
      expect(adminNames.has('update_settings')).toBe(true)
      expect(pubNames.has('update_settings')).toBe(false)
      expect(pubNames.has('get_site')).toBe(true)

      const forbidden = await pubClient.callTool({
        name: 'update_settings',
        arguments: { patch: { name: 'Nope' }, reason: REASON },
      })
      expect(forbidden.isError).toBe(true)
      const err = (forbidden.structuredContent as { error: { code: string; message: string; recovery?: string } }).error
      expect(err.code).toBe('forbidden')
      expect(err.message.length).toBeGreaterThan(0)
      expect(err.recovery).toBeTruthy()
      const text = (forbidden.content as { type: string; text: string }[])[0]?.text ?? ''
      expect(text).toMatch(/^ERROR forbidden:/)
    } finally {
      await adminClient.close()
      await adminTransport.close()
      await pubClient.close()
      await pubTransport.close()
    }
  })

  it('happy path: read, draft write, publish, undo_change, create_preview_link', async () => {
    const { client, transport } = await connect(adminSecret)
    try {
      const site = await client.callTool({ name: 'get_site', arguments: {} })
      expect(site.isError).toBeFalsy()
      expect((site.structuredContent as { site: { name: string } }).site.name).toBeTruthy()

      const edited = await client.callTool({
        name: 'edit_text',
        arguments: {
          path: pagePath,
          find: 'Hello contract world.',
          replace: 'Hello published world.',
          reason: REASON,
        },
      })
      expect(edited.isError).toBeFalsy()
      const changeId = (edited.structuredContent as { change: { id: string } }).change.id

      const published = await client.callTool({
        name: 'publish_change',
        arguments: { change_id: changeId },
      })
      expect(published.isError).toBeFalsy()
      await untilPublished(adminSecret, changeId)

      const undone = await client.callTool({
        name: 'undo_change',
        arguments: { change_id: changeId, reason: 'MCP contract: put the greeting back.' },
      })
      expect(undone.isError).toBeFalsy()
      const undoId = (undone.structuredContent as { change: { id: string } }).change.id
      await untilPublished(adminSecret, undoId)

      const status = await client.callTool({ name: 'preview_links_status', arguments: {} })
      expect(status.isError).toBeFalsy()
      expect((status.structuredContent as { enabled: boolean; configured: boolean }).enabled).toBe(true)
      expect((status.structuredContent as { configured: boolean }).configured).toBe(true)

      const draft = await client.callTool({
        name: 'edit_text',
        arguments: {
          path: pagePath,
          find: 'Hello contract world.',
          replace: 'Hello shared draft.',
          reason: REASON,
        },
      })
      expect(draft.isError).toBeFalsy()

      const link = await client.callTool({
        name: 'create_preview_link',
        arguments: { subject_type: 'page', subject_id: pageId, days: 7, label: 'Contract' },
      })
      expect(link.isError).toBeFalsy()
      const url = (link.structuredContent as { url: string }).url
      expect(url).toMatch(new RegExp(`^${PREVIEW_ORIGIN}/s/[A-Za-z0-9_-]{43}$`))
    } finally {
      await client.close()
      await transport.close()
    }
  })

  it('admin_undo_change: admin token undoes another principal\'s publish; publisher is forbidden', async () => {
    const page = await admin.post('/pages', { title: 'MCP Admin Undo', template: 'standard' })
    expect(page.status).toBe(200)
    const undoPageId = page.body.page.id as string
    const undoPagePath = page.body.page.path as string
    const ops = await admin.post(`/pages/${undoPageId}/ops`, {
      baseRevision: 0,
      ops: [
        {
          op: 'add_block',
          block: {
            type: 'RichText',
            props: {
              content: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Publisher owns this publish.' }] }],
              },
            },
          },
        },
      ],
    })
    expect(ops.status).toBe(200)
    const pub = await admin.post(`/pages/${undoPageId}/publish`, {})
    expect(pub.status).toBe(200)
    expect((await admin.job(pub.body.jobId)).state).toBe('done')

    const { client: pubClient, transport: pubTransport } = await connect(publisherSecret)
    const { client: adminClient, transport: adminTransport } = await connect(adminSecret)
    try {
      const edited = await pubClient.callTool({
        name: 'edit_text',
        arguments: {
          path: undoPagePath,
          find: 'Publisher owns this publish.',
          replace: 'Publisher published this line.',
          reason: REASON,
        },
      })
      expect(edited.isError).toBeFalsy()
      const changeId = (edited.structuredContent as { change: { id: string } }).change.id

      const published = await pubClient.callTool({
        name: 'publish_change',
        arguments: { change_id: changeId },
      })
      expect(published.isError).toBeFalsy()
      await untilPublished(publisherSecret, changeId)

      const forbidden = await pubClient.callTool({
        name: 'admin_undo_change',
        arguments: { change_id: changeId, reason: 'Publisher must not admin-undo.' },
      })
      expect(forbidden.isError).toBe(true)
      const err = (forbidden.structuredContent as { error: { code: string } }).error
      expect(err.code).toBe('forbidden')

      const adminUndo = await adminClient.callTool({
        name: 'admin_undo_change',
        arguments: { change_id: changeId, reason: 'MCP contract: admin undoes publisher publish.' },
      })
      expect(adminUndo.isError).toBeFalsy()
      const body = adminUndo.structuredContent as {
        undoChangeId?: string
        published?: boolean
        original?: { id: string; status: string }
      }
      expect(body.published).toBe(true)
      expect(body.original?.id).toBe(changeId)
      // Undo row is owned by the original token; poll with the publisher secret.
      if (body.undoChangeId) await untilPublished(publisherSecret, body.undoChangeId)
    } finally {
      await pubClient.close()
      await pubTransport.close()
      await adminClient.close()
      await adminTransport.close()
    }
  })

  it('serves initialize instructions and the instructions guide resource', async () => {
    const { client, transport } = await connect(adminSecret)
    try {
      const instructions = client.getInstructions()
      expect(instructions).toBeTruthy()
      expect(instructions).toContain('get_site')
      expect(instructions).toContain('undo_change')

      const resources = await client.listResources()
      const uris = resources.resources.map((r) => r.uri)
      expect(uris).toContain('sitebuilder://guide/instructions')
      expect(uris).toContain('sitebuilder://you')
      expect(uris).toContain('sitebuilder://soul')

      const guide = await client.readResource({ uri: 'sitebuilder://guide/instructions' })
      const text = guide.contents.map((c) => ('text' in c ? c.text : '')).join('')
      expect(text).toContain('get_site')
      expect(text.length).toBeGreaterThan(500)
    } finally {
      await client.close()
      await transport.close()
    }
  })
})
