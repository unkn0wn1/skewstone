// Official MCP client SDK against the built server (Streamable HTTP).
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { OPERATIONS, inputJsonSchema } from '../../server/services/agent/operations'
import { Client as ApiClient } from './client'
import { ADMIN_EMAIL, PASSWORD, lastEmail, startServer, tokenFrom, type TestServer } from './server'

const PREVIEW_ORIGIN = 'https://preview.example.org'
const REASON = 'MCP contract test: the owner asked for this change.'

const BRIEF_QUESTION = {
  kind: 'question',
  question: {
    id: 'audience',
    prompt: 'Who is it mainly for?',
    chips: ['Existing supporters', 'New visitors'],
    allowFreeText: true,
  },
}

const BRIEF_RICH = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Join us on Thursday evening.' }] }] }

const BRIEF_PLAN = {
  kind: 'plan',
  plan: {
    title: 'Volunteer evening',
    slug: 'volunteer-evening',
    template: 'standard',
    purpose: 'Invite people to a volunteer evening',
    audience: 'Existing supporters',
    usage: 'standard',
    contentNotes: 'We meet on Thursdays.',
    cta: { kind: 'none' },
    tone: 'primary',
    sections: [{ type: 'RichText', purpose: 'The invitation', props: { content: BRIEF_RICH } }],
    seoTitle: 'Volunteer evening',
    seoDescription: 'Join us on Thursday evening.',
    summary: "Here's what I'll build: a short invitation.",
  },
}

let server: TestServer
let admin: ApiClient
let adminSecret = ''
let publisherSecret = ''
let pageId = ''
let reviewId = ''
let pagePath = ''

function mcpUrl(tools?: string) {
  const url = new URL(`${server.baseUrl}/agent/mcp`)
  if (tools) url.searchParams.set('tools', tools)
  return url
}

async function connect(secret: string, tools?: string) {
  const client = new Client({ name: 'skewstone-mcp-contract', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(mcpUrl(tools), {
    requestInit: { headers: { authorization: `Bearer ${secret}` } },
  })
  await client.connect(transport)
  return { client, transport }
}

async function untilLive(secret: string, pageId: string, live: boolean) {
  for (let i = 0; i < 60; i++) {
    const { client, transport } = await connect(secret)
    try {
      const result = await client.callTool({ name: 'get_page', arguments: { page_id: pageId } })
      const page = (result.structuredContent as { page?: { is_live?: boolean } }).page
      if (page && page.is_live === live) return page
    } finally {
      await client.close()
      await transport.close()
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`page ${pageId} did not become is_live=${live}`)
}

function pageFacts(body: { page: { title: string; template: string; workflowState: string; publishedVersionId: string | null }; doc: { blocks: { type: string }[]; seo: { title?: string; description?: string } } }) {
  return {
    title: body.page.title,
    template: body.page.template,
    workflow: body.page.workflowState,
    publishedVersionId: body.page.publishedVersionId,
    types: body.doc.blocks.map((b) => b.type),
    seoTitle: body.doc.seo.title,
    seoDescription: body.doc.seo.description,
  }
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
  const replies = join(mkdtempSync(join(tmpdir(), 'sb-mcp-brief-')), 'replies.json')
  writeFileSync(replies, JSON.stringify([BRIEF_QUESTION, BRIEF_PLAN, BRIEF_QUESTION, BRIEF_PLAN]))
  server = await startServer({
    SITEBUILDER_AGENT_GATEWAY: '1',
    SITEBUILDER_PREVIEW_ORIGIN: PREVIEW_ORIGIN,
    SITEBUILDER_AI_PROVIDER: 'mock',
    SITEBUILDER_AI_MOCK_REPLIES: replies,
  })
  admin = new ApiClient(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)

  const page = await admin.post('/pages', { title: 'MCP Contract', template: 'standard' })
  expect(page.status).toBe(200)
  pageId = page.body.page.id
  pagePath = page.body.page.path
  const ops = await admin.post('/gui/pages/ops', { page_id: pageId,
    base_revision: 0, reason: 'Autosaved in the page editor',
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
  reviewId = pub.body.reviewId as string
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
  it('the default tools/list is the core set; list_ops is the role-filtered catalog', async () => {
    const { client: adminClient, transport: adminTransport } = await connect(adminSecret)
    const { client: pubClient, transport: pubTransport } = await connect(publisherSecret)
    try {
      const core = ['call_tool', 'describe_op', 'get_site', 'list_ops', 'load_tools']
      expect((await adminClient.listTools()).tools.map((t) => t.name).sort()).toEqual(core)
      expect((await pubClient.listTools()).tools.map((t) => t.name).sort()).toEqual(core)

      const adminOps = await adminClient.callTool({ name: 'list_ops', arguments: {} })
      const pubOps = await pubClient.callTool({ name: 'list_ops', arguments: {} })
      expect(adminOps.isError).toBeFalsy()
      expect(pubOps.isError).toBeFalsy()
      const adminNames = (adminOps.structuredContent as { ops: { name: string }[] }).ops.map((o) => o.name).sort()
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
      expect(adminNames).toContain('list_sites')
      expect(adminNames).toContain('create_site')
      expect(adminNames).toContain('start_page_brief')
      expect(adminNames).toContain('get_page_brief')
      expect(adminNames).toContain('answer_page_brief')
      expect(adminNames).toContain('build_page_brief')
      expect(adminNames).toContain('reset_user_totp')
      expect(adminNames).toContain('create_backup_key')
      expect(adminNames).not.toContain('load_tools')
      const offered = (await adminClient.listTools()).tools.map((t) => t.name)
      expect(offered).not.toContain('reset_user_totp')
      expect(offered).not.toContain('create_backup_key')

      const pubNames = new Set((pubOps.structuredContent as { ops: { name: string }[] }).ops.map((o) => o.name))
      expect(pubNames.has('get_site')).toBe(true)
      expect(pubNames.has('edit_text')).toBe(true)
      expect(pubNames.has('update_settings')).toBe(false)
      expect(pubNames.has('invite_user')).toBe(false)
      expect(pubNames.has('reset_user_totp')).toBe(false)
      expect(pubNames.has('create_backup_key')).toBe(false)
      expect(pubNames.has('admin_undo_change')).toBe(false)
      expect(pubNames.has('get_soul')).toBe(false)
      expect(pubNames.has('approve_soul_proposal')).toBe(false)
      expect(pubNames.has('approve_media_crop')).toBe(true)
      expect(pubNames.has('suggest_media_alt')).toBe(true)
      expect(pubNames.has('suggest_media_alt_batch')).toBe(true)
      expect(pubNames.has('get_media')).toBe(true)
      expect(pubNames.has('list_templates')).toBe(true)
      expect(pubNames.has('list_template_versions')).toBe(true)
      expect(pubNames.has('embed_screen')).toBe(true)
      expect(pubNames.has('plugin_catalog')).toBe(true)
      expect(pubNames.has('list_component_styles')).toBe(false)
      expect(pubNames.has('archive_embed')).toBe(false)
      expect(pubNames.has('accept_memory')).toBe(true)
      expect(pubNames.has('get_agent_alerts')).toBe(false)
      expect(pubNames.has('test_agent_alerts')).toBe(false)
      expect(pubNames.has('list_ai_models')).toBe(false)
      expect(pubNames.has('update_backup_settings')).toBe(false)
      expect(pubNames.has('install_plugin_archive')).toBe(false)
      expect(pubNames.has('list_domains')).toBe(false)
      expect(pubNames.has('change_domain')).toBe(false)
      expect(pubNames.has('list_notifications')).toBe(true)
      expect(pubNames.has('agent_presets')).toBe(false)
      expect(pubNames.has('list_agent_audit')).toBe(false)
      expect(pubNames.has('list_sites')).toBe(true)
      expect(pubNames.has('create_site')).toBe(false)
      expect(pubNames.has('start_page_brief')).toBe(true)
      expect(pubNames.has('get_page_brief')).toBe(true)
      expect(pubNames.has('answer_page_brief')).toBe(true)
      expect(pubNames.has('build_page_brief')).toBe(true)
      expect(pubNames.has('get_page_version')).toBe(true)
      expect(pubNames.has('checkpoint_page')).toBe(true)
      expect(pubNames.has('restore_page_from_bin')).toBe(true)
      expect(pubNames.has('list_reviews')).toBe(true)
      expect(pubNames.has('get_review')).toBe(true)
      expect(pubNames.has('add_review_comment')).toBe(true)
      expect(pubNames.has('list_site_parts')).toBe(true)
      expect(pubNames.has('get_site_part_doc')).toBe(true)
      expect(pubNames.has('list_site_part_versions')).toBe(true)
      expect(pubNames.has('edit_site_part')).toBe(false)
      expect(pubNames.has('list_agent_changes')).toBe(false)
      expect(pubNames.has('get_agent_change')).toBe(false)
      expect(pubNames.has('preview_agent_change')).toBe(false)
      expect(pubNames.has('load_tools')).toBe(false)
    } finally {
      await adminClient.close()
      await adminTransport.close()
      await pubClient.close()
      await pubTransport.close()
    }
  })

  it('discovers a tool, reads its schema, and calls it through call_tool', async () => {
    const { client, transport } = await connect(adminSecret)
    try {
      const found = await client.callTool({ name: 'list_ops', arguments: { group: 'content' } })
      expect(found.isError).toBeFalsy()
      const names = (found.structuredContent as { ops: { name: string }[] }).ops.map((o) => o.name)
      expect(names).toContain('get_page')
      expect(names).not.toContain('update_settings')

      const described = await client.callTool({ name: 'describe_op', arguments: { name: 'get_page' } })
      expect(described.isError).toBeFalsy()
      const spec = described.structuredContent as { callable: boolean; inputSchema: { type: string; properties: Record<string, unknown> } }
      expect(spec.callable).toBe(true)
      expect(spec.inputSchema.type).toBe('object')
      expect(spec.inputSchema.properties.page_id).toBeTruthy()

      const loaded = await client.callTool({ name: 'load_tools', arguments: { names: ['get_page', 'edit_text'] } })
      expect(loaded.isError).toBeFalsy()
      const schemas = (loaded.structuredContent as { tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] }).tools
      expect(schemas.map((t) => t.name)).toEqual(['get_page', 'edit_text'])
      expect(schemas[0]!.inputSchema.properties.page_id).toBeTruthy()
      const dumped = await client.callTool({ name: 'load_tools', arguments: { groups: ['content'] } })
      expect(dumped.isError).toBe(true)
      expect((dumped.structuredContent as { error: { code: string; message: string } }).error.code).toBe('validation_failed')
      expect((dumped.structuredContent as { error: { message: string } }).error.message).toMatch(/names, not groups/)

      const called = await client.callTool({
        name: 'call_tool',
        arguments: { name: 'get_page', arguments: { page_id: pageId } },
      })
      expect(called.isError).toBeFalsy()
      expect((called.structuredContent as { page: { page_id: string } }).page.page_id).toBe(pageId)
    } finally {
      await client.close()
      await transport.close()
    }
  })

  it('get_media matches a session: metadata, crops and usage', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
    const form = new FormData()
    form.append('file', new Blob([png], { type: 'image/png' }), 'contract.png')
    form.append('reason', 'Uploaded contract.png in the media library')
    const uploaded = await admin.req('POST', '/media', undefined, { form })
    expect(uploaded.status).toBe(200)
    const mediaId = uploaded.body.results[0].media.media_id as string
    const session = await admin.get(`/media/${mediaId}`)
    expect(session.status).toBe(200)

    const { client, transport } = await connect(adminSecret)
    try {
      const token = await client.callTool({ name: 'get_media', arguments: { media_id: mediaId } })
      expect(token.isError).toBeFalsy()
      const body = { ...(token.structuredContent as Record<string, unknown>) }
      delete body.site_content_notice
      expect(body.media).toEqual(session.body.media)
      expect(body.crops).toEqual(session.body.crops)
      expect(body.usedOn).toEqual(session.body.usedOn)
    } finally {
      await client.close()
      await transport.close()
    }
  })

  it('page history matches a session: one version, a checkpoint, and a bin restore', async () => {
    const page = await admin.get(`/pages/${pageId}`)
    const versionId = page.body.page.publishedVersionId as string
    const sessionVersion = await admin.get(`/pages/${pageId}/versions/${versionId}`)
    expect(sessionVersion.status).toBe(200)

    const { client, transport } = await connect(adminSecret)
    const { client: pubClient, transport: pubTransport } = await connect(publisherSecret)
    try {
      const tokenVersion = await client.callTool({ name: 'get_page_version', arguments: { page_id: pageId, version_id: versionId } })
      expect(tokenVersion.isError).toBeFalsy()
      const tokenBody = tokenVersion.structuredContent as { version: unknown; doc: unknown }
      expect(tokenBody.version).toEqual(sessionVersion.body.version)
      expect(tokenBody.doc).toEqual(sessionVersion.body.doc)
      const pubVersion = await pubClient.callTool({ name: 'get_page_version', arguments: { page_id: pageId, version_id: versionId } })
      expect(pubVersion.isError).toBeFalsy()
      expect((pubVersion.structuredContent as { version: unknown }).version).toEqual(sessionVersion.body.version)

      const sessionCp = await admin.post(`/pages/${pageId}/checkpoint`, { summary: 'Contract checkpoint' })
      expect(sessionCp.status).toBe(200)
      expect(sessionCp.body.versionId).toMatch(/^ver_/)
      const tokenCp = await client.callTool({
        name: 'checkpoint_page',
        arguments: { page_id: pageId, summary: 'Contract checkpoint', reason: REASON },
      })
      expect(tokenCp.isError).toBeFalsy()
      expect((tokenCp.structuredContent as { versionId: string }).versionId).toMatch(/^ver_/)

      const made = await admin.post('/pages', { title: 'Bin contract', template: 'standard', slug: `bin-contract-${Date.now()}` })
      expect(made.status).toBe(200)
      const binId = made.body.page.id as string
      const deleted = await client.callTool({ name: 'delete_page', arguments: { page_id: binId, reason: REASON } })
      expect(deleted.isError).toBeFalsy()
      const restored = await client.callTool({ name: 'restore_page_from_bin', arguments: { page_id: binId, reason: REASON } })
      expect(restored.isError).toBeFalsy()
      expect((restored.structuredContent as { ok: boolean; moved: boolean }).ok).toBe(true)
      expect((restored.structuredContent as { moved: boolean }).moved).toBe(false)
      expect((await admin.get(`/pages/${binId}`)).body.page.deletedAt).toBeNull()

      const sessionMade = await admin.post('/pages', { title: 'Bin session', template: 'standard', slug: `bin-session-${Date.now()}` })
      const sessionId = sessionMade.body.page.id as string
      expect((await admin.del(`/pages/${sessionId}`)).status).toBe(200)
      const sessionRestored = await admin.post(`/pages/${sessionId}/restore`, {})
      expect(sessionRestored.status).toBe(200)
      expect(sessionRestored.body).toMatchObject({ ok: true, moved: false, page_id: sessionId })
      expect((await admin.get(`/pages/${sessionId}`)).body.page.deletedAt).toBeNull()
    } finally {
      await client.close()
      await transport.close()
      await pubClient.close()
      await pubTransport.close()
    }
  })

  it('a publish record matches a session: the list, one record, and a comment', async () => {
    const sessionList = await admin.get('/reviews')
    expect(sessionList.status).toBe(200)
    const sessionGet = await admin.get(`/reviews/${reviewId}`)
    expect(sessionGet.status).toBe(200)

    const { client, transport } = await connect(adminSecret)
    try {
      const tokenList = await client.callTool({ name: 'list_reviews', arguments: {} })
      expect(tokenList.isError).toBeFalsy()
      const tokenItems = (tokenList.structuredContent as { items: { id: string }[] }).items
      expect(tokenItems.map((row) => row.id)).toEqual(sessionList.body.items.map((row: { id: string }) => row.id))

      const tokenGet = await client.callTool({ name: 'get_review', arguments: { review_id: reviewId } })
      expect(tokenGet.isError).toBeFalsy()
      expect((tokenGet.structuredContent as { review: { id: string } }).review.id).toBe(sessionGet.body.review.id)

      const sessionComment = await admin.post(`/reviews/${reviewId}/comments`, { body: 'From the session.' })
      expect(sessionComment.status).toBe(200)
      expect(sessionComment.body.id).toMatch(/^cmt_/)
      const tokenComment = await client.callTool({
        name: 'add_review_comment',
        arguments: { review_id: reviewId, body: 'From the token.', reason: REASON },
      })
      expect(tokenComment.isError).toBeFalsy()
      expect((tokenComment.structuredContent as { id: string }).id).toMatch(/^cmt_/)
    } finally {
      await client.close()
      await transport.close()
    }
  })

  it('a site part by id matches a session', async () => {
    const sessionList = await admin.get('/site-parts')
    expect(sessionList.status).toBe(200)
    const sessionItems = sessionList.body.items as { id: string }[]
    const { client, transport } = await connect(adminSecret)
    try {
      const tokenList = await client.callTool({ name: 'list_site_parts', arguments: {} })
      expect(tokenList.isError).toBeFalsy()
      const tokenItems = (tokenList.structuredContent as { items: { id: string }[] }).items
      expect(tokenItems.map((row) => row.id)).toEqual(sessionItems.map((row) => row.id))
      const id = sessionItems[0]?.id
      if (!id) return
      const sessionGet = await admin.get(`/site-parts/${id}`)
      expect(sessionGet.status).toBe(200)
      const tokenGet = await client.callTool({ name: 'get_site_part_doc', arguments: { site_part_id: id } })
      expect(tokenGet.isError).toBeFalsy()
      expect((tokenGet.structuredContent as { revision: number; part: { id: string } }).part.id).toBe(id)
      expect((tokenGet.structuredContent as { revision: number }).revision).toBe(sessionGet.body.revision)
    } finally {
      await client.close()
      await transport.close()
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
    const ops = await admin.post('/gui/pages/ops', { page_id: undoPageId,
      base_revision: 0, reason: 'Autosaved in the page editor',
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
      expect(uris).toContain('sitebuilder://site-voice')
      expect(uris).not.toContain('sitebuilder://soul')

      const guide = await client.readResource({ uri: 'sitebuilder://guide/instructions' })
      const text = guide.contents.map((c) => ('text' in c ? c.text : '')).join('')
      expect(text).toContain('get_site')
      expect(text).toContain('sitebuilder://site-voice')
      expect(text).not.toContain('sitebuilder://soul')
      expect(text.length).toBeGreaterThan(500)
      const voice = await client.readResource({ uri: 'sitebuilder://site-voice' })
      const voiceText = voice.contents.map((c) => ('text' in c ? c.text : '')).join('')
      expect(voiceText).toContain("Write the site's words like this.")
      expect(voiceText).not.toContain('Write in plain English, with British spelling.')
    } finally {
      await client.close()
      await transport.close()
    }
  })

  it('a token runs a page brief and undo matches a hand-built page and page type', async () => {
    expect((await admin.patch('/settings', { ai: { enabled: true, provider: 'xai', model: 'grok-4' } })).status).toBe(200)

    const sessionStarted = await admin.post('/ai/page-briefs', { prompt: 'A winter blanket appeal for existing supporters.' })
    expect(sessionStarted.status).toBe(200)
    expect(sessionStarted.body.state).toBe('interviewing')
    const sessionAnswered = await admin.post(`/ai/page-briefs/${sessionStarted.body.id}/answers`, { questionId: 'audience', chip: 'Existing supporters' })
    expect(sessionAnswered.body.state).toBe('planned')
    const kept = [{ type: 'RichText', purpose: 'The invitation', props: { content: BRIEF_RICH } }]
    const sessionBuilt = await admin.post(`/ai/page-briefs/${sessionStarted.body.id}/build`, { saveAsTemplate: true, sections: kept })
    expect(sessionBuilt.status).toBe(200)
    expect(sessionBuilt.body.pageId).toMatch(/^pg_/)
    expect(sessionBuilt.body.templateId).toMatch(/^tpl_/)
    expect(sessionBuilt.body.changeId).toMatch(/^chg_/)

    const { client, transport } = await connect(adminSecret)
    try {
      const started = await client.callTool({
        name: 'start_page_brief',
        arguments: { prompt: 'A winter blanket appeal for existing supporters.', reason: REASON },
      })
      expect(started.isError).toBeFalsy()
      const briefId = (started.structuredContent as { id: string; state: string }).id
      expect((started.structuredContent as { state: string }).state).toBe('interviewing')

      const answered = await client.callTool({
        name: 'answer_page_brief',
        arguments: { brief_id: briefId, question_id: 'audience', chip: 'Existing supporters', reason: REASON },
      })
      expect(answered.isError).toBeFalsy()
      expect((answered.structuredContent as { state: string }).state).toBe('planned')

      const built = await client.callTool({
        name: 'build_page_brief',
        arguments: { brief_id: briefId, save_as_template: true, sections: kept, reason: REASON },
      })
      expect(built.isError).toBeFalsy()
      const builtBody = built.structuredContent as { pageId: string; templateId: string; changeId: string; state: string }
      expect(builtBody.state).toBe('built')
      expect(builtBody.pageId).toMatch(/^pg_/)
      expect(builtBody.templateId).toMatch(/^tpl_/)
      expect(builtBody.changeId).toMatch(/^chg_/)

      const sessionPage = await admin.get(`/pages/${sessionBuilt.body.pageId}`)
      const tokenPage = await admin.get(`/pages/${builtBody.pageId}`)
      expect(pageFacts(tokenPage.body)).toEqual(pageFacts(sessionPage.body))

      const hand = await client.callTool({
        name: 'create_page',
        arguments: { title: 'Hand appeal', page_type: 'standard', sections: [{ type: 'RichText', props: { content: BRIEF_RICH } }], reason: REASON },
      })
      expect(hand.isError).toBeFalsy()
      const handBody = hand.structuredContent as { change: { id: string }; result: { page_id: string } }

      await client.callTool({ name: 'publish_change', arguments: { change_id: builtBody.changeId } })
      await client.callTool({ name: 'publish_change', arguments: { change_id: handBody.change.id } })
      await untilPublished(adminSecret, builtBody.changeId)
      await untilPublished(adminSecret, handBody.change.id)
      await untilLive(adminSecret, builtBody.pageId, true)
      await untilLive(adminSecret, handBody.result.page_id, true)

      const briefUndo = await client.callTool({
        name: 'undo_change',
        arguments: { change_id: builtBody.changeId, reason: 'Take the brief page down.' },
      })
      const handUndo = await client.callTool({
        name: 'undo_change',
        arguments: { change_id: handBody.change.id, reason: 'Take the hand page down.' },
      })
      expect(briefUndo.isError).toBeFalsy()
      expect(handUndo.isError).toBeFalsy()
      const briefOffline = (briefUndo.structuredContent as { result: { pages_taken_offline: string[] } }).result.pages_taken_offline
      const handOffline = (handUndo.structuredContent as { result: { pages_taken_offline: string[] } }).result.pages_taken_offline
      expect(briefOffline).toEqual(['Volunteer evening'])
      expect(handOffline).toEqual(['Hand appeal'])
      await untilLive(adminSecret, builtBody.pageId, false)
      await untilLive(adminSecret, handBody.result.page_id, false)
      expect((await admin.get(`/pages/${builtBody.pageId}`)).body.page.publishedVersionId).toBeNull()
      expect((await admin.get(`/pages/${handBody.result.page_id}`)).body.page.publishedVersionId).toBeNull()

      const typePublish = await client.callTool({
        name: 'publish_page_type',
        arguments: { id: builtBody.templateId, reason: REASON },
      })
      expect(typePublish.isError).toBeFalsy()
      const defined = await client.callTool({
        name: 'define_page_type',
        arguments: {
          key: 'hand-appeal',
          rules: { label: 'Hand appeal', allowed_blocks: ['RichText', 'Hero'], required_blocks: [], starting_blocks: [] },
          reason: REASON,
        },
      })
      expect(defined.isError).toBeFalsy()
      const handTypeId = (defined.structuredContent as { id: string }).id
      const handTypePublish = await client.callTool({
        name: 'publish_page_type',
        arguments: { id: handTypeId, reason: REASON },
      })
      expect(handTypePublish.isError).toBeFalsy()

      const listed = await client.callTool({ name: 'list_changes', arguments: { limit: 20 } })
      const typeChanges = ((listed.structuredContent as { changes: { change_id: string; title: string }[] }).changes)
        .filter((c) => c.title === 'publish_page_type')
      expect(typeChanges.length).toBeGreaterThanOrEqual(2)
      for (const row of typeChanges.slice(0, 2)) {
        const undone = await client.callTool({
          name: 'undo_change',
          arguments: { change_id: row.change_id, reason: 'Unpublish the page type.' },
        })
        expect(undone.isError).toBeFalsy()
      }
      expect((await admin.get(`/templates/${builtBody.templateId}`)).body.template.publishedVersionId).toBeNull()
      expect((await admin.get(`/templates/${handTypeId}`)).body.template.publishedVersionId).toBeNull()
      expect((await admin.get(`/pages/${builtBody.pageId}`)).status).toBe(200)
    } finally {
      await client.close()
      await transport.close()
    }
  })

  it('reset_user_totp and create_backup_key: an admin succeeds, a publisher is forbidden, and the key is not audited', async () => {
    const { client: adminClient, transport: adminTransport } = await connect(adminSecret)
    // A fresh publisher token. The shared one is already near the auto-pause limit (three blocked calls).
    let lowerClose: (() => Promise<void>) | undefined
    try {
      const users = await adminClient.callTool({ name: 'list_users', arguments: {} })
      expect(users.isError).toBeFalsy()
      const pub = (users.structuredContent as { items: { id: string; email: string }[] }).items.find((u) => u.email === 'mcp-pub@example.org')
      expect(pub?.id).toBeTruthy()

      const reset = await adminClient.callTool({ name: 'reset_user_totp', arguments: { user_id: pub!.id, reason: REASON } })
      expect(reset.isError).toBeFalsy()
      expect(reset.structuredContent).toMatchObject({ ok: true })
      expect(JSON.stringify(reset)).not.toMatch(/otpauth:|BEGIN/)

      const minted = await admin.post('/agent/tokens', { name: 'Lower role probe', ownerUserId: pub!.id })
      expect(minted.status).toBe(200)
      const lower = await connect(minted.body.secret as string)
      lowerClose = async () => { await lower.client.close(); await lower.transport.close() }

      const deniedReset = await lower.client.callTool({ name: 'reset_user_totp', arguments: { user_id: pub!.id, reason: REASON } })
      expect(deniedReset.isError).toBe(true)
      expect((deniedReset.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')

      const made = await adminClient.callTool({ name: 'create_backup_key', arguments: { reason: REASON } })
      expect(made.isError).toBeFalsy()
      const key = (made.structuredContent as { key: string; fingerprint: string; replaced: string | null })
      expect(key.key.length).toBeGreaterThan(20)
      expect(key.fingerprint.length).toBeGreaterThan(8)
      expect(key.replaced).toBeNull()

      const again = await adminClient.callTool({ name: 'create_backup_key', arguments: { reason: REASON } })
      expect(again.isError).toBe(true)
      expect((again.structuredContent as { error: { code: string } }).error.code).toBe('conflict')
      expect(JSON.stringify(again)).not.toContain(key.key)

      const deniedKey = await lower.client.callTool({ name: 'create_backup_key', arguments: { reason: REASON } })
      expect(deniedKey.isError).toBe(true)
      expect((deniedKey.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')

      const audit = await adminClient.callTool({ name: 'read_audit_log', arguments: { page_size: 50 } })
      expect(audit.isError).toBeFalsy()
      const events = (audit.structuredContent as { items: { action: string; details: unknown }[] }).items
      const created = events.find((event) => event.action === 'backup.key_created')
      expect(created).toBeTruthy()
      const details = JSON.stringify(created!.details)
      expect(details).toContain(key.fingerprint)
      expect(details).not.toContain(key.key)
      expect(JSON.stringify(audit)).not.toContain(key.key)

      const backups = await adminClient.callTool({ name: 'list_backups', arguments: {} })
      expect(backups.isError).toBeFalsy()
      const listed = JSON.stringify(backups)
      expect(listed).not.toContain(key.key)
      expect(listed).toContain(key.fingerprint)
    } finally {
      await lowerClose?.()
      await adminClient.close()
      await adminTransport.close()
    }
  })

  it('set_page_details sets the parent, social image and canonical URL, refuses a cycle, and forbids a read-only token', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
    const form = new FormData()
    form.append('file', new Blob([png], { type: 'image/png' }), 'details.png')
    form.append('reason', 'Uploaded details.png in the media library')
    const uploaded = await admin.req('POST', '/media', undefined, { form })
    expect(uploaded.status).toBe(200)
    const mediaId = uploaded.body.results[0].media.media_id as string
    const stamp = Date.now()
    const parent = await admin.post('/pages', { title: 'Details parent', template: 'standard', slug: `details-parent-${stamp}` })
    const child = await admin.post('/pages', { title: 'Details child', template: 'standard', slug: `details-child-${stamp}` })
    expect(parent.status).toBe(200)
    expect(child.status).toBe(200)
    const parentId = parent.body.page.id as string
    const childId = child.body.page.id as string

    // A fresh draft token. The shared admin token is already at its 30 edits a minute by this point in the file.
    const writer = await admin.post('/agent/tokens', { name: 'Page details writer', access: 'draft' })
    expect(writer.status).toBe(200)
    const { client, transport } = await connect(writer.body.secret as string)
    try {
      const parented = await client.callTool({
        name: 'set_page_details',
        arguments: { page_id: childId, parent_id: parentId, reason: REASON },
      })
      expect(parented.isError).toBeFalsy()
      const parentedBody = parented.structuredContent as { change: { id: string }; result: { path: string } }
      expect(parentedBody.change.id).toMatch(/^chg_/)
      expect(parentedBody.result.path).toBe(`/details-parent-${stamp}/details-child-${stamp}`)

      const pictured = await client.callTool({
        name: 'set_page_details',
        arguments: { page_id: childId, image: mediaId, change_id: parentedBody.change.id, reason: REASON },
      })
      expect(pictured.isError).toBeFalsy()
      expect((pictured.structuredContent as { result: { seo: { image: string } } }).result.seo.image).toBe(mediaId)

      const linked = await client.callTool({
        name: 'set_page_details',
        arguments: { page_id: childId, canonical: 'https://example.org/details', change_id: parentedBody.change.id, reason: REASON },
      })
      expect(linked.isError).toBeFalsy()
      expect((linked.structuredContent as { result: { seo: { canonical: string } } }).result.seo.canonical).toBe('https://example.org/details')

      const cycle = await client.callTool({
        name: 'set_page_details',
        arguments: { page_id: parentId, parent_id: childId, reason: REASON },
      })
      expect(cycle.isError).toBe(true)
      const cycleErr = (cycle.structuredContent as { error: { code: string; message: string } }).error
      expect(cycleErr.code).toBe('validation_failed')
      expect(cycleErr.message).toMatch(/inside itself/)
    } finally {
      await client.close()
      await transport.close()
    }

    const reader = await admin.post('/agent/tokens', { name: 'Read only details', access: 'read' })
    expect(reader.status).toBe(200)
    const lower = await connect(reader.body.secret as string)
    try {
      const refused = await lower.client.callTool({
        name: 'set_page_details',
        arguments: { page_id: childId, title: 'Nope', reason: REASON },
      })
      expect(refused.isError).toBe(true)
      expect((refused.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')
    } finally {
      await lower.client.close()
      await lower.transport.close()
    }
  })
})

// ADR 0031: a token is its person. One person, publisher on the first site and admin on Harbour, nothing on Canal; one
// token; the site is picked by the URL, as in the builder. On a multisite install every site, the first too, is /agent/s/<slug>/.
describe('one person, one token, several sites (ADR 0031)', () => {
  const KATE = 'kate.multisite@example.org'
  let ms: TestServer
  let kateSecret = ''
  let firstSiteOnly = ''
  let pagePathA = ''
  let first = ''
  let opSecret = ''
  let kateSites: unknown[] = []

  async function connectAt(secret: string, site: string) {
    const client = new Client({ name: 'skewstone-mcp-contract', version: '1.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL(`${ms.baseUrl}/agent/s/${site}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${secret}` } },
    })
    await client.connect(transport)
    return { client, transport, async close() { await client.close(); await transport.close() } }
  }

  /** A bare MCP initialize, to see the HTTP answer when sign-in is refused. */
  async function initialize(secret: string, site: string | null) {
    const res = await fetch(`${ms.baseUrl}/agent${site ? `/s/${site}` : ''}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '1' } } }),
    })
    return { status: res.status, body: (await res.json()) as { error?: { code: string; message: string } } }
  }

  beforeAll(async () => {
    ms = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1', SITEBUILDER_MULTISITE: '1' })
    const op = new ApiClient(ms.baseUrl)
    await op.login(ADMIN_EMAIL, PASSWORD)
    // A published page on the first site.
    const page = await op.post('/pages', { title: 'Two sites', template: 'standard' })
    pagePathA = page.body.page.path
    const text = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello from the first site.' }] }] }
    expect((await op.post('/gui/pages/ops', { page_id: page.body.page.id, base_revision: 0, reason: 'Autosaved in the page editor', ops: [{ op: 'add_block', block: { type: 'RichText', props: { content: text } } }] })).status).toBe(200)
    expect((await op.job((await op.post(`/pages/${page.body.page.id}/publish`, {})).body.jobId)).state).toBe('done')
    // Kate: invited by email as a publisher on the first site, as today.
    expect((await op.post('/users', { email: KATE, name: 'Kate', role: 'publisher' })).status).toBe(200)
    let invite = ''
    for (let i = 0; i < 100 && !invite; i++) {
      await new Promise((r) => setTimeout(r, 100))
      try {
        invite = tokenFrom(lastEmail(ms.outbox, KATE).text)
      } catch {}
    }
    const accepted = await new ApiClient(ms.baseUrl).post('/auth/invite/accept', { token: invite, name: 'Kate', password: PASSWORD })
    expect(accepted.status).toBe(200)
    // Harbour, where she is an admin, and Canal, where she has nothing.
    expect((await op.post('/sites', { name: 'Harbour', slug: 'harbour' })).status).toBe(201)
    expect((await op.post('/sites', { name: 'Canal', slug: 'canal' })).status).toBe(201)
    const added = await op.post('/s/harbour/users', { email: KATE, name: 'Kate', role: 'admin' })
    expect(added.status).toBe(200)
    expect(added.body.existing).toBe(true)

    const kate = new ApiClient(ms.baseUrl)
    await kate.login(KATE, PASSWORD)
    const sites = (await kate.get('/sites')).body.sites as { id: string; slug: string; role: string }[]
    expect(sites.map((x) => [x.slug, x.role])).toEqual([[sites[0]!.slug, 'publisher'], ['harbour', 'admin']])
    first = sites[0]!.slug
    kateSites = sites
    // Her own token, made on the first site where she is a publisher: no site list, so every site she can open.
    const made = await kate.post(`/users/${accepted.body.user.id}/tokens`, { name: 'Kate\'s Claude' })
    expect(made.status).toBe(200)
    expect(made.body.token.siteIds).toBeNull()
    kateSecret = made.body.secret
    const limited = await kate.post('/s/harbour/agent/tokens', { name: 'First site only', siteIds: [sites[0]!.id] })
    expect(limited.status).toBe(200)
    firstSiteOnly = limited.body.secret
    const opTok = await op.post('/agent/tokens', { name: 'Operator' })
    expect(opTok.status).toBe(200)
    opSecret = opTok.body.secret
  }, 120_000)

  afterAll(async () => {
    await ms?.stop()
  })

  it('publishes on the first site, where she is a publisher', async () => {
    const a = await connectAt(kateSecret, first)
    try {
      const you = (await a.client.callTool({ name: 'get_site', arguments: {} })).structuredContent as { you: { owner_role: string } }
      expect(you.you.owner_role).toBe('publisher')
      const edited = await a.client.callTool({ name: 'edit_text', arguments: { path: pagePathA, find: 'Hello from the first site.', replace: 'Hello from Kate.', reason: REASON } })
      expect(edited.isError).toBeFalsy()
      const changeId = (edited.structuredContent as { change: { id: string } }).change.id
      expect((await a.client.callTool({ name: 'publish_change', arguments: { change_id: changeId } })).isError).toBeFalsy()
      let status = ''
      for (let i = 0; i < 60 && status !== 'published'; i++) {
        status = ((await a.client.callTool({ name: 'get_change', arguments: { change_id: changeId } })).structuredContent as { change: { status: string } }).change.status
        if (status !== 'published') await new Promise((r) => setTimeout(r, 200))
      }
      expect(status).toBe('published')
    } finally {
      await a.close()
    }
  })

  it('runs an admin operation on Harbour, and the same operation is forbidden on the first site', async () => {
    const b = await connectAt(kateSecret, 'harbour')
    const a = await connectAt(kateSecret, first)
    try {
      expect(((await b.client.callTool({ name: 'get_site', arguments: {} })).structuredContent as { you: { owner_role: string } }).you.owner_role).toBe('admin')
      const onB = await b.client.callTool({ name: 'update_settings', arguments: { patch: { name: 'Harbour Trust' }, reason: REASON } })
      expect(onB.isError).toBeFalsy()
      const onA = await a.client.callTool({ name: 'update_settings', arguments: { patch: { name: 'Nope' }, reason: REASON } })
      expect(onA.isError).toBe(true)
      expect((onA.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')
      const names = async (c: Client) => new Set(((await c.callTool({ name: 'list_ops', arguments: {} })).structuredContent as { ops: { name: string }[] }).ops.map((o) => o.name))
      expect((await names(b.client)).has('update_settings')).toBe(true)
      expect((await names(a.client)).has('update_settings')).toBe(false)
    } finally {
      await a.close()
      await b.close()
    }
  })

  it('credential ops use her role on the site in the URL, and a backup key is refused off site #1', async () => {
    const wrongSite = await initialize(firstSiteOnly, 'harbour')
    expect(wrongSite.status).toBe(403)
    expect(wrongSite.body.error).toMatchObject({ code: 'forbidden' })

    const harbour = await connectAt(kateSecret, 'harbour')
    const op = await connectAt(opSecret, first)
    const opHarbour = await connectAt(opSecret, 'harbour')
    try {
      const users = await harbour.client.callTool({ name: 'list_users', arguments: {} })
      expect(users.isError).toBeFalsy()
      const people = (users.structuredContent as { items: { id: string; email: string }[] }).items
      const operator = people.find((u) => u.email !== KATE)
      const kate = people.find((u) => u.email === KATE)
      expect(operator?.id).toBeTruthy()
      expect(kate?.id).toBeTruthy()
      // The other person on Harbour is the operator who created it. Kate is an admin, so that reset is above her.
      const invited = await opHarbour.client.callTool({ name: 'invite_user', arguments: { email: 'harbour-editor@example.org', name: 'Harbour Editor', role: 'designer', active: true, reason: REASON } })
      expect(invited.isError).toBeFalsy()
      const editorId = (invited.structuredContent as { user: { id: string } }).user.id

      const reset = await harbour.client.callTool({ name: 'reset_user_totp', arguments: { user_id: editorId, reason: REASON } })
      expect(reset.isError).toBeFalsy()
      expect(reset.structuredContent).toMatchObject({ ok: true })

      // Fresh tokens so these refusals do not pause Kate's shared token (three blocked calls pauses it).
      const homeProbe = await op.client.callTool({ name: 'create_token', arguments: { name: 'Publisher probe', owner_user_id: kate!.id, reason: REASON } })
      expect(homeProbe.isError).toBeFalsy()
      const home = await connectAt((homeProbe.structuredContent as { secret: string }).secret, first)
      try {
        const onHome = await home.client.callTool({ name: 'reset_user_totp', arguments: { user_id: editorId, reason: REASON } })
        expect(onHome.isError).toBe(true)
        expect((onHome.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')
        const keyAtHome = await home.client.callTool({ name: 'create_backup_key', arguments: { reason: REASON } })
        expect(keyAtHome.isError).toBe(true)
        expect((keyAtHome.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')
      } finally {
        await home.close()
      }

      const harbourProbe = await opHarbour.client.callTool({ name: 'create_token', arguments: { name: 'Harbour admin probe', owner_user_id: kate!.id, reason: REASON } })
      expect(harbourProbe.isError).toBeFalsy()
      const harbourAdmin = await connectAt((harbourProbe.structuredContent as { secret: string }).secret, 'harbour')
      try {
        const above = await harbourAdmin.client.callTool({ name: 'reset_user_totp', arguments: { user_id: operator!.id, reason: REASON } })
        expect(above.isError).toBe(true)
        expect((above.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')
        const keyOnHarbour = await harbourAdmin.client.callTool({ name: 'create_backup_key', arguments: { reason: REASON } })
        expect(keyOnHarbour.isError).toBe(true)
        expect((keyOnHarbour.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')
      } finally {
        await harbourAdmin.close()
      }

      const made = await op.client.callTool({ name: 'create_backup_key', arguments: { reason: REASON } })
      expect(made.isError).toBeFalsy()
      const key = (made.structuredContent as { key?: string; fingerprint: string }).key
      expect(key && key.length).toBeGreaterThan(20)
      const audit = await op.client.callTool({ name: 'read_audit_log', arguments: { page_size: 20 } })
      const events = (audit.structuredContent as { items: { action: string; details: unknown }[] }).items
      const created = events.find((event) => event.action === 'backup.key_created')
      expect(created).toBeTruthy()
      expect(JSON.stringify(created!.details)).toContain((made.structuredContent as { fingerprint: string }).fingerprint)
      expect(JSON.stringify(audit)).not.toContain(key)
    } finally {
      await harbour.close()
      await op.close()
      await opHarbour.close()
    }
  })

  it('is forbidden on a site where she has no membership', async () => {
    const r = await initialize(kateSecret, 'canal')
    expect(r.status).toBe(403)
    expect(r.body.error).toMatchObject({ code: 'forbidden' })
    expect(r.body.error!.message).toMatch(/no access to this site/)
  })

  it('a token limited to the first site is refused on Harbour', async () => {
    const refused = await initialize(firstSiteOnly, 'harbour')
    expect(refused.status).toBe(403)
    expect(refused.body.error!.message).toMatch(/limited to other sites/)
    expect((await initialize(firstSiteOnly, first)).status).toBe(200)
  })

  it('list_sites over MCP is her switcher list, on any site', async () => {
    const b = await connectAt(kateSecret, 'harbour')
    try {
      const listed = (await b.client.callTool({ name: 'list_sites', arguments: {} })).structuredContent as { sites: unknown[] }
      expect(listed.sites).toEqual(kateSites.map((site) => ({ ...(site as Record<string, unknown>), this_token_can_use: true })))
    } finally {
      await b.close()
    }
  })

  it('create_site is for operators: forbidden to her as an admin, and an operator token\'s new site works with it at once', async () => {
    const b = await connectAt(kateSecret, 'harbour')
    const op = await connectAt(opSecret, first)
    try {
      const refused = await b.client.callTool({ name: 'create_site', arguments: { name: 'Lighthouse', reason: REASON } })
      expect(refused.isError).toBe(true)
      expect((refused.structuredContent as { error: { code: string } }).error.code).toBe('forbidden')
      const created = await op.client.callTool({ name: 'create_site', arguments: { name: 'Lighthouse', reason: REASON } })
      expect(created.isError).toBeFalsy()
      expect((created.structuredContent as { slug: string }).slug).toBe('lighthouse')
      expect((await initialize(opSecret, 'lighthouse')).status).toBe(200)
      expect((await initialize(kateSecret, 'lighthouse')).status).toBe(403)
    } finally {
      await op.close()
      await b.close()
    }
  })

  it('set_page_details refuses a parent that lives on another site', async () => {
    const session = new ApiClient(ms.baseUrl)
    await session.login(ADMIN_EMAIL, PASSWORD)
    const stamp = Date.now()
    const home = await session.post('/pages', { title: 'Home child', template: 'standard', slug: `home-child-${stamp}` })
    const away = await session.post('/s/harbour/pages', { title: 'Harbour parent', template: 'standard', slug: `harbour-parent-${stamp}` })
    expect(home.status).toBe(200)
    expect(away.status).toBe(200)
    const a = await connectAt(opSecret, first)
    try {
      const refused = await a.client.callTool({
        name: 'set_page_details',
        arguments: { page_id: home.body.page.id, parent_id: away.body.page.id, reason: REASON },
      })
      expect(refused.isError).toBe(true)
      expect((refused.structuredContent as { error: { code: string; message: string } }).error.code).toBe('not_found')
    } finally {
      await a.close()
    }
  })

  it('the un-prefixed address names the site to use instead', async () => {
    const r = await initialize(kateSecret, null)
    expect(r.status).toBe(410)
    expect(r.body.error!.message).toContain(`/agent/s/${first}/mcp`)
  })
})
