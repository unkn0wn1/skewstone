import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { ADMIN_EMAIL, lastEmail, liveSiteRoot, PASSWORD, startServer, tokenFrom, type TestServer } from './server'

let server: TestServer
let reader = ''
const drafts: Record<'mcp' | 'rest', string> = { mcp: '', rest: '' }
const reason = 'The owner asked for columns on this page.'

const para = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

beforeAll(async () => {
  server = await startServer({ SITEBUILDER_AGENT_GATEWAY: '1' })
  const admin = new Client(server.baseUrl)
  await admin.login(ADMIN_EMAIL, PASSWORD)
  const invited = await admin.post('/users', { email: 'pat@example.org', name: 'Pat', role: 'publisher' })
  expect(invited.status).toBe(200)
  let invite = ''
  for (let i = 0; i < 50 && !invite; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    try {
      invite = tokenFrom(lastEmail(server.outbox, 'pat@example.org').text)
    } catch {
      invite = ''
    }
  }
  expect(invite, 'invite email').toBeTruthy()
  expect((await new Client(server.baseUrl).post('/auth/invite/accept', { token: invite, name: 'Pat', password: PASSWORD })).status).toBe(200)
  const people = (await admin.get('/users')).body.items as { id: string; role: string }[]
  const pat = people.find((person) => person.role === 'publisher')
  expect(pat?.id).toBeTruthy()
  const mcpTok = await admin.post('/agent/tokens', { name: 'Pat MCP', access: 'draft', ownerUserId: pat!.id })
  const restTok = await admin.post('/agent/tokens', { name: 'Pat REST', access: 'draft', ownerUserId: pat!.id })
  const reads = await admin.post('/agent/tokens', { name: 'Pat reads', access: 'read', ownerUserId: pat!.id })
  expect(mcpTok.status).toBe(200)
  expect(restTok.status).toBe(200)
  expect(reads.status).toBe(200)
  drafts.mcp = mcpTok.body.secret
  drafts.rest = restTok.body.secret
  reader = reads.body.secret
}, 60_000)

afterAll(async () => {
  await server?.stop()
})

interface CallResult {
  ok: boolean
  status: number
  body: any
}

async function mcp(token: string, name: string, args: Record<string, unknown>): Promise<CallResult> {
  const res = await fetch(`${server.baseUrl}/agent/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const payload = (await res.json()) as { result?: { isError?: boolean; structuredContent?: any; content?: { text: string }[] } }
  const result = payload.result
  return { ok: res.ok && result?.isError !== true, status: res.status, body: result?.isError ? { error: { code: result.content?.[0]?.text ?? '', message: result.content?.[0]?.text ?? '' } } : result?.structuredContent }
}

async function rest(token: string, method: string, path: string, body?: Record<string, unknown>): Promise<CallResult> {
  const res = await fetch(`${server.baseUrl}/agent/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  })
  const payload = (await res.json()) as any
  return { ok: res.ok && !payload.error, status: res.status, body: payload }
}

function call(kind: 'mcp' | 'rest', name: string, args: Record<string, unknown>, token = drafts[kind]): Promise<CallResult> {
  if (kind === 'mcp') return mcp(token, name, args)
  if (name === 'get_page') return rest(token, 'GET', `/page?page_id=${encodeURIComponent(String(args.page_id))}`)
  if (name === 'discard_change') return rest(token, 'POST', `/changes/${args.change_id}/discard`, { reason: args.reason })
  if (name === 'publish_change') return rest(token, 'POST', `/changes/${args.change_id}/publish`, { reason: args.reason })
  const path: Record<string, string> = {
    create_page: '/edits/create-page',
    add_component: '/edits/add-component',
    edit_component: '/edits/component',
    move_component: '/edits/move-component',
    remove_component: '/edits/remove-component',
  }
  return rest(token, 'POST', path[name]!, args)
}

async function htmlAt(slug: string): Promise<string> {
  const file = join(liveSiteRoot(server.dir), 'current', slug, 'index.html')
  for (let i = 0; i < 40; i++) {
    if (existsSync(file)) return readFileSync(file, 'utf8')
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Published HTML was not written at ${file}`)
}

async function exercise(kind: 'mcp' | 'rest') {
  const slug = `columns-${kind}`
  const story = await call(kind, 'create_page', { title: `Story ${kind}`, page_type: 'story', slug: `story-${kind}`, reason })
  expect(story.ok, JSON.stringify(story.body)).toBe(true)
  const storyId = story.body.result.page_id as string
  const denied = await call(kind, 'add_component', { page_id: storyId, type: 'Columns', props: { ratio: '1:1', columns: [{ blocks: [] }, { blocks: [] }] }, change_id: story.body.change.id, reason })
  expect(denied.ok).toBe(false)
  expect(JSON.stringify(denied.body)).toMatch(/isn't allowed/)
  const refused = await call(kind, 'add_component', { page_id: storyId, type: 'RichText', props: { content: para('No') }, reason }, reader)
  expect(refused.ok, JSON.stringify(refused.body)).toBe(false)
  expect(refused.status === 403 || String(refused.body?.error?.code ?? refused.body?.error?.message).toLowerCase().includes('forbidden'), JSON.stringify(refused.body)).toBe(true)

  const created = await call(kind, 'create_page', { title: `Columns ${kind}`, page_type: 'standard', slug, reason })
  expect(created.ok, JSON.stringify(created.body)).toBe(true)
  const pageId = created.body.result.page_id as string
  const changeId = created.body.change.id as string
  const columns = await call(kind, 'add_component', {
    page_id: pageId,
    type: 'Columns',
    props: { ratio: '2:1', gap: 'medium', columns: [{ blocks: [] }, { blocks: [] }] },
    change_id: changeId,
    reason,
  })
  expect(columns.ok, JSON.stringify(columns.body)).toBe(true)
  const parentId = columns.body.result.sections_now.find((section: { type: string }) => section.type === 'Columns').block_id as string

  const hero = await call(kind, 'add_component', { page_id: pageId, type: 'Hero', props: { heading: 'Open' }, column: 0, parent_id: parentId, change_id: changeId, reason })
  expect(hero.ok).toBe(false)
  expect(JSON.stringify(hero.body)).toMatch(/hero/i)
  const nested = await call(kind, 'add_component', { page_id: pageId, type: 'Columns', props: {}, column: 0, parent_id: parentId, change_id: changeId, reason })
  expect(nested.ok).toBe(false)
  expect(JSON.stringify(nested.body)).toMatch(/inside another Columns/i)

  const quote = await call(kind, 'add_component', {
    page_id: pageId,
    type: 'Quote',
    props: { text: 'Left column words', attribution: 'A volunteer' },
    column: 0,
    parent_id: parentId,
    change_id: changeId,
    reason,
  })
  expect(quote.ok, JSON.stringify(quote.body)).toBe(true)
  const quoteId = quote.body.result.sections_now.find((section: { type: string }) => section.type === 'Quote').block_id as string
  const text = await call(kind, 'add_component', {
    page_id: pageId,
    type: 'RichText',
    props: { content: para('Right column words') },
    column: 1,
    parent_id: parentId,
    change_id: changeId,
    reason,
  })
  expect(text.ok, JSON.stringify(text.body)).toBe(true)
  const textId = text.body.result.sections_now.find((section: { type: string }) => section.type === 'RichText').block_id as string

  const edited = await call(kind, 'edit_component', { page_id: pageId, block_id: quoteId, props: { text: 'Left column words, edited' }, change_id: changeId, reason })
  expect(edited.ok, JSON.stringify(edited.body)).toBe(true)
  const moved = await call(kind, 'move_component', { page_id: pageId, block_id: quoteId, to_index: 1, column: 1, parent_id: parentId, change_id: changeId, reason })
  expect(moved.ok, JSON.stringify(moved.body)).toBe(true)
  expect(moved.body.result.sections_now.find((section: { block_id: string }) => section.block_id === quoteId).column).toBe(1)
  const back = await call(kind, 'move_component', { page_id: pageId, block_id: quoteId, to_index: 0, column: 0, parent_id: parentId, change_id: changeId, reason })
  expect(back.ok, JSON.stringify(back.body)).toBe(true)

  const laid = await call(kind, 'edit_component', {
    page_id: pageId,
    block_id: parentId,
    props: { stack: [1, 0], align: ['bottom', 'top'] },
    change_id: changeId,
    reason,
  })
  expect(laid.ok, JSON.stringify(laid.body)).toBe(true)
  const divider = await call(kind, 'add_component', { page_id: pageId, type: 'Divider', props: { space: 'small' }, column: 0, parent_id: parentId, change_id: changeId, reason })
  expect(divider.ok, JSON.stringify(divider.body)).toBe(true)
  const dividerId = divider.body.result.sections_now.find((section: { type: string }) => section.type === 'Divider').block_id as string
  const removed = await call(kind, 'remove_component', { page_id: pageId, block_id: dividerId, change_id: changeId, reason })
  expect(removed.ok, JSON.stringify(removed.body)).toBe(true)
  expect(removed.body.result.sections_now.some((section: { type: string }) => section.type === 'Divider')).toBe(false)

  const page = await call(kind, 'get_page', { page_id: pageId })
  expect(page.ok, JSON.stringify(page.body)).toBe(true)
  const sections = page.body.sections as { block_id: string; type: string; props: any; parent_id?: string; column?: number }[]
  const container = sections.find((section) => section.block_id === parentId)!
  expect(container.props.ratio).toBe('2:1')
  expect(container.props.gap).toBe('medium')
  expect(container.props.stack).toEqual([1, 0])
  expect(container.props.columns).toEqual([
    { align: 'bottom', block_ids: [quoteId] },
    { align: 'top', block_ids: [textId] },
  ])
  expect(JSON.stringify(container.props)).not.toContain('Left column words')
  expect(sections.filter((section) => section.block_id === quoteId)).toHaveLength(1)
  expect(sections.find((section) => section.block_id === quoteId)).toMatchObject({ parent_id: parentId, column: 0, props: { text: 'Left column words, edited' } })
  expect(sections.find((section) => section.block_id === textId)).toMatchObject({ parent_id: parentId, column: 1 })

  const published = await call(kind, 'publish_change', { change_id: changeId, reason })
  expect(published.ok, JSON.stringify(published.body)).toBe(true)
  const html = await htmlAt(slug)
  expect(html.indexOf('Right column words')).toBeLessThan(html.indexOf('Left column words, edited'))
  expect(html).toContain('data-ratio="2:1"')
  expect(html).toContain('class="section sk-columns sp-m"')
  expect(html).toContain('<div class="sk-col" data-col="1" data-align="bottom">')
  expect(html).toContain('<div class="sk-col" data-col="2" data-align="top">')
  expect(html).not.toContain('<section class="section sk-columns')

  const again = await call(kind, 'edit_component', { page_id: pageId, block_id: quoteId, props: { text: 'This edit is discarded' }, reason })
  expect(again.ok, JSON.stringify(again.body)).toBe(true)
  const undone = await call(kind, 'discard_change', { change_id: again.body.change.id, reason: 'The owner changed their mind.' })
  expect(undone.ok, JSON.stringify(undone.body)).toBe(true)
  const restored = await call(kind, 'get_page', { page_id: pageId })
  expect(restored.body.sections.find((section: { block_id: string }) => section.block_id === quoteId).props.text).toBe('Left column words, edited')
}

describe('Columns over HTTP', () => {
  it('edits columns through MCP for a publisher and refuses a read-only token', async () => {
    await exercise('mcp')
  }, 120_000)

  it('edits columns through REST for a publisher and refuses a read-only token', async () => {
    await exercise('rest')
  }, 120_000)
})
