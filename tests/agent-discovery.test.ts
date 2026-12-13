// Cheap role-filtered discovery: list_ops / describe_op, and the shrunk default MCP tools/list.
import { describe, expect, it } from 'vitest'
import { handleRpc, loadTools, toolList, type RpcRequest } from '../server/services/agent/mcp'
import { canCallOperation, listOpsFor } from '../server/services/agent/discovery'
import { OPERATIONS, invoke, agentPrincipal } from '../server/services/agent/operations'
import { CORE_MCP_TOOL_NAMES, parseToolGroups, TOOL_GROUPS } from '../shared/agent/toolsets'
import { CHARS_PER_TOKEN, DEFAULT_TOOL_LIST_TOKENS, LIST_OPS_TOKENS, budgetChars } from '../shared/agent/context-budget'
import { addToken, world } from './agent-helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

/** Pre-PR3 default tools/list was the content group + helpers (~37.9k tok). Kept as the before number for the PR. */
export const BEFORE_DEFAULT_TOOL_LIST_TOKENS = 37_925
export const BEFORE_DEFAULT_TOOL_LIST_CHARS = 113_774

describe('cheap discovery', () => {
  it('default tools/list is the core set plus load_tools and call_tool', () => {
    expect(parseToolGroups(undefined).mode).toBe('core')
    const names = toolList().map((t) => t.name)
    expect(names).toEqual([...CORE_MCP_TOOL_NAMES, 'load_tools', 'call_tool'])
    const shown = JSON.stringify(toolList())
    expect(shown.length).toBeLessThan(budgetChars(DEFAULT_TOOL_LIST_TOKENS))
    expect(Math.ceil(shown.length / CHARS_PER_TOKEN)).toBeLessThan(BEFORE_DEFAULT_TOOL_LIST_TOKENS)
  })

  it('list_ops differs for publisher vs admin, and a denied op never appears', async () => {
    const w = await world()
    const adminNames = listOpsFor(w.agent, OPERATIONS).ops.map((o) => o.name)
    expect(adminNames).toContain('update_settings')
    expect(adminNames).toContain('edit_text')
    expect(adminNames).toContain('set_banner')

    const pub = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const pubNames = listOpsFor(pub.agent, OPERATIONS).ops.map((o) => o.name)
    expect(pubNames).toContain('edit_text')
    expect(pubNames).toContain('list_ops')
    expect(pubNames).not.toContain('update_settings')
    expect(pubNames).not.toContain('invite_user')
    expect(pubNames).not.toContain('set_banner') // sitePart.edit is editor+

    const denied = await world([{ label: 'No settings', actions: ['manage_settings'], result: 'deny' }])
    const deniedNames = listOpsFor(denied.agent, OPERATIONS).ops.map((o) => o.name)
    expect(deniedNames).not.toContain('update_settings')
    expect(deniedNames).not.toContain('get_settings')
    expect(deniedNames).toContain('edit_text')
    expect(canCallOperation(denied.agent, OPERATIONS.find((o) => o.name === 'update_settings')!)).toBe(false)

    const listed = (handleRpc(denied.ctx, denied.agent, rpc('tools/call', { name: 'list_ops', arguments: {} })) as any).result.structuredContent
    expect(listed.ops.map((o: { name: string }) => o.name)).not.toContain('update_settings')
    expect(JSON.stringify(listed).length).toBeLessThan(budgetChars(LIST_OPS_TOKENS))
  })

  it('describe_op returns schema and marks non-callable ops', async () => {
    const w = await world()
    const ok = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'describe_op', arguments: { name: 'edit_text' } })) as any).result.structuredContent
    expect(ok.callable).toBe(true)
    expect(ok.inputSchema.type).toBe('object')
    expect(ok.example.input).toBeTruthy()
    expect(ok.undo).toEqual({ kind: 'draft' })

    const snap = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'unpublish_page' }) as any
    expect(snap.undo).toEqual({ kind: 'snapshot' })
    const exempt = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'revoke_token' }) as any
    expect(exempt.undo.kind).toBe('exempt')
    expect(exempt.undo.reason.length).toBeGreaterThan(3)

    const pub = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const closed = invoke(w.ctx, agentPrincipal(pub.agent, 'mcp'), 'describe_op', { name: 'update_settings' }) as any
    expect(closed.callable).toBe(false)
    expect(closed.why_not).toMatch(/role|deny|access/i)
    expect(closed.inputSchema.type).toBe('object')
    expect(closed.undo).toEqual({ kind: 'snapshot' })
  })

  it('load_tools empty no longer dumps every tool name; with groups it filters to callable', async () => {
    const w = await world()
    const index = loadTools({}, w.agent) as any
    expect(index.groups.map((g: { name: string }) => g.name)).toEqual([...TOOL_GROUPS])
    expect(index.groups[0].tools).toBeUndefined()
    expect(index.next_steps).toContain('list_ops')

    const pub = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const loaded = loadTools({ groups: ['site_admin'] }, pub.agent) as any
    const names = loaded.groups[0].tools.map((t: { name: string }) => t.name)
    expect(names).not.toContain('update_settings')
    expect(names).toContain('list_memory')
  })

  it('tools/list with agent uses the same canCallOperation filter as list_ops', async () => {
    const w = await world()
    const pub = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const selection = parseToolGroups(TOOL_GROUPS.join(','))
    const adminListed = new Set(toolList(selection, w.agent).map((t) => t.name))
    const pubListed = new Set(toolList(selection, pub.agent).map((t) => t.name))
    const adminOps = new Set(listOpsFor(w.agent, OPERATIONS).ops.map((o) => o.name))
    const pubOps = new Set(listOpsFor(pub.agent, OPERATIONS).ops.map((o) => o.name))
    expect(adminListed.has('update_settings')).toBe(true)
    expect(pubListed.has('update_settings')).toBe(false)
    expect(pubListed.has('admin_undo_change')).toBe(false)
    for (const name of pubOps) expect(pubListed.has(name)).toBe(true)
    for (const name of adminOps) expect(adminListed.has(name)).toBe(true)
    expect([...pubListed].every((n) => pubOps.has(n) || n === 'load_tools' || n === 'call_tool')).toBe(true)
  })
})
