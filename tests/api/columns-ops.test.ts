// Columns is not in the catalogue yet. SITEBUILDER_TEST_COLUMNS registers it for this server only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, PASSWORD, startServer, type TestServer } from './server'

let server: TestServer
let admin: Client
const REASON = 'The owner asked for a column.'

const agent = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
  fetch(`${server.baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${init.token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })

const json = async (response: Response) => ({ status: response.status, body: (await response.json().catch(() => null)) as Record<string, any> })
const rest = async (path: string, token: string, body: unknown) => json(await agent(`/agent/v1${path}`, { method: 'POST', token, body }))
const mcp = async (token: string, name: string, args: unknown) => {
  const response = await json(await agent('/agent/mcp', { method: 'POST', token, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } }))
  return response.body.result as { isError: boolean; structuredContent: any }
}

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1', SITEBUILDER_TEST_COLUMNS: '1' })
  admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  const settings = await admin.patch('/settings', { choices: { checks: { pageTypeRules: 'warn' } } })
  expect(settings.status).toBe(200)
})

afterAll(async () => {
  await server?.stop()
})

async function pageWithColumns(): Promise<string> {
  const slug = `col${Date.now().toString(36)}`
  const created = await admin.post('/pages', { title: 'Columns page', template: 'standard', slug })
  expect(created.status, JSON.stringify(created.body)).toBe(200)
  const id = created.body.page.id as string
  const added = await admin.post(`/pages/${id}/ops`, {
    baseRevision: 0,
    ops: [{ op: 'add_block', block: { type: 'Columns', props: { columns: [{ blocks: [] }, { blocks: [] }] } } }],
  })
  expect(added.status, JSON.stringify(added.body)).toBe(200)
  return id
}

function columnBlocks(doc: { blocks: { type: string; props: { columns?: { blocks: { id: string; type: string; props: { text?: string } }[] }[] } }[] }) {
  const section = doc.blocks.find((block) => block.type === 'Columns')
  return section?.props.columns ?? []
}

async function runFlow(pageId: string, call: (name: string, args: Record<string, unknown>) => Promise<{ changeId: string; sections: { block_id: string; type: string; parent_id?: string; column?: number }[] }>) {
  const added = await call('add_component', { page_id: pageId, type: 'Quote', props: { text: 'Hello there.', attribution: 'A volunteer' }, column: 0, index: 0, reason: REASON })
  const child = added.sections.find((section) => section.type === 'Quote')
  expect(child).toMatchObject({ type: 'Quote', column: 0 })
  expect(child?.parent_id).toMatch(/^b_/)
  const moved = await call('move_component', { page_id: pageId, block_id: child!.block_id, to_index: 0, column: 1, change_id: added.changeId, reason: REASON })
  expect(moved.sections.find((section) => section.block_id === child!.block_id)?.column).toBe(1)
  await call('edit_component', { page_id: pageId, block_id: child!.block_id, props: { text: 'Goodbye there.' }, change_id: added.changeId, reason: REASON })
  await call('remove_component', { page_id: pageId, block_id: child!.block_id, change_id: added.changeId, reason: REASON })
  await call('discard_change', { change_id: added.changeId, reason: 'The owner changed their mind.' })
  const back = await admin.get(`/pages/${pageId}`)
  expect(back.status).toBe(200)
  const slots = columnBlocks(back.body.doc)
  expect(slots).toHaveLength(2)
  expect(slots.every((slot) => slot.blocks.length === 0)).toBe(true)
}

describe('column edits over MCP and REST', () => {
  it('lets a draft token edit a column and undo it, and refuses a read-only token', async () => {
    const draft = await admin.post('/agent/tokens', { name: 'Column editor', access: 'draft' })
    const reader = await admin.post('/agent/tokens', { name: 'Column reader', access: 'read' })
    expect(draft.status).toBe(200)
    const draftToken = draft.body.secret as string
    const readToken = reader.body.secret as string

    const restPage = await pageWithColumns()
    await runFlow(restPage, async (name, args) => {
      const path = name === 'discard_change' ? `/changes/${args.change_id}/discard` : `/edits/${name === 'add_component' ? 'add-component' : name === 'move_component' ? 'move-component' : name === 'edit_component' ? 'component' : 'remove-component'}`
      const response = await rest(path, draftToken, args)
      expect(response.status, `${name} ${JSON.stringify(response.body)}`).toBe(200)
      return { changeId: (response.body.change?.id ?? args.change_id) as string, sections: response.body.result?.sections_now ?? [] }
    })

    const mcpPage = await pageWithColumns()
    await runFlow(mcpPage, async (name, args) => {
      const result = await mcp(draftToken, name, args)
      expect(result.isError, `${name} ${JSON.stringify(result.structuredContent)}`).toBe(false)
      return { changeId: (result.structuredContent.change?.id ?? args.change_id) as string, sections: result.structuredContent.result?.sections_now ?? [] }
    })

    const denied = await rest('/edits/add-component', readToken, { page_id: restPage, type: 'Divider', props: { space: 'small' }, column: 0, reason: REASON })
    expect(denied.status).toBe(403)
    expect(denied.body.error.code).toBe('forbidden')
    const deniedMcp = await mcp(readToken, 'add_component', { page_id: mcpPage, type: 'Divider', props: { space: 'small' }, column: 0, reason: REASON })
    expect(deniedMcp.isError).toBe(true)
    expect(deniedMcp.structuredContent.error.code).toBe('forbidden')
  })
})
