// Tool groups label list_ops and the reference. tools/list is the core set. Any ?tools= value is refused.
import { describe, expect, it } from 'vitest'
import { handleRpc, toolGroup, toolList, type RpcRequest } from '../server/services/agent/mcp'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'
import { OPERATIONS } from '../server/services/agent/operations'
import { CORE_MCP_TOOL_NAMES, TOOL_GROUPS, TOOLS_QUERY_REFUSED, hasToolsQuery } from '../shared/agent/toolsets'
import { addToken, world } from './agent-helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })
const names = (tools: { name: string }[]) => tools.map((t) => t.name)

describe('tool groups', () => {
  it('puts every site-management tool in a non-default group and every other tool in content', () => {
    const admin = new Set(ADMIN_OPERATIONS.map((o) => o.name).filter((name) => name !== 'get_job'))
    for (const o of OPERATIONS) expect(toolGroup(o) === 'content', o.name).toBe(!admin.has(o.name))
    expect(toolGroup(OPERATIONS.find((o) => o.name === 'get_job')!)).toBe('content')
    for (const g of TOOL_GROUPS) expect(OPERATIONS.some((o) => toolGroup(o) === g), g).toBe(true)
  })

  it('treats any tools query as a value, and an empty one as none', () => {
    expect(hasToolsQuery(undefined)).toBe(false)
    expect(hasToolsQuery('')).toBe(false)
    expect(hasToolsQuery('   ')).toBe(false)
    expect(hasToolsQuery([])).toBe(false)
    for (const raw of ['all', 'ALL', 'site_admin', 'content', 'content,site_admin', 'nope', ['design', 'plugins']]) {
      expect(hasToolsQuery(raw), String(raw)).toBe(true)
    }
    expect(TOOLS_QUERY_REFUSED).toMatch(/no \?tools=/)
    expect(TOOLS_QUERY_REFUSED).toMatch(/\?tools=all/)
    expect(TOOLS_QUERY_REFUSED).toMatch(/call_tool/)
    expect(TOOLS_QUERY_REFUSED).toMatch(/list_ops/)
  })

  it('lists the core discovery set, and nothing else', () => {
    expect(names(toolList())).toEqual([...CORE_MCP_TOOL_NAMES, 'load_tools', 'call_tool'])
    expect(names(toolList())).not.toContain('update_settings')
    expect(names(toolList())).not.toContain('edit_text')
  })
})

describe('load_tools and call_tool', () => {
  it('load_tools returns schemas for the names asked, and refuses a group', async () => {
    const w = await world()
    const loaded = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'load_tools', arguments: { names: ['update_settings'] } })) as any).result
    expect(loaded.isError).toBe(false)
    const tool = loaded.structuredContent.tools.find((t: any) => t.name === 'update_settings')
    expect(tool.inputSchema.type).toBe('object')
    expect(tool.description.length).toBeGreaterThan(50)
    expect(loaded.structuredContent.next_steps).toContain('call_tool')
    const groups = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'load_tools', arguments: { groups: ['site_admin'] } })) as any).result
    expect(groups.isError).toBe(true)
    expect(groups.structuredContent.error.code).toBe('validation_failed')
    expect(groups.structuredContent.error.message).toMatch(/names, not groups/)
    const empty = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'load_tools', arguments: {} })) as any).result
    expect(empty.isError).toBe(true)
    expect(empty.structuredContent.error.code).toBe('validation_failed')
    const many = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'load_tools', arguments: { names: Array.from({ length: 9 }, (_, i) => `tool_${i}`) } })) as any).result
    expect(many.isError).toBe(true)
    expect(many.structuredContent.error.code).toBe('validation_failed')
  })

  it('call_tool runs a hidden tool with the same access, deny rules and audit as a direct call', async () => {
    const w = await world()
    const r = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'call_tool', arguments: { name: 'update_settings', arguments: { patch: { name: 'Renamed via call_tool' }, reason: 'The owner asked to rename the site.' } } }))) as any
    expect(r.result.isError).toBe(false)
    expect(JSON.stringify(r.result.structuredContent)).toContain('Renamed via call_tool')
    const ro = addToken(w, { name: 'Reader', access: 'read' })
    const refused = (await handleRpc(w.ctx, ro.agent, rpc('tools/call', { name: 'call_tool', arguments: { name: 'update_settings', arguments: { patch: { name: 'X' }, reason: 'The owner asked to rename the site.' } } }))) as any
    expect(refused.result.structuredContent.error.code).toBe('forbidden')
    const denied = await world([{ label: 'No settings', actions: ['manage_settings'], result: 'deny' }])
    const d = (await handleRpc(denied.ctx, denied.agent, rpc('tools/call', { name: 'call_tool', arguments: { name: 'update_settings', arguments: { patch: { name: 'X' }, reason: 'The owner asked to rename the site.' } } }))) as any
    expect(d.result.structuredContent.error.code).toBe('rule_denied')
  })

  it('a hidden tool can also be called by name directly, and call_tool will not call itself', async () => {
    const w = await world()
    const direct = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'get_settings', arguments: {} }))) as any
    expect(direct.result.isError).toBe(false)
    const loop = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'call_tool', arguments: { name: 'call_tool', arguments: {} } }))) as any
    expect(loop.result.structuredContent.error.code).toBe('validation_failed')
  })
})
