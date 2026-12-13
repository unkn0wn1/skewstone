// Tool groups on the MCP door: core discovery by default; full groups on request; always callable via call_tool.
import { describe, expect, it } from 'vitest'
import { handleRpc, toolGroup, toolList, type RpcRequest } from '../server/services/agent/mcp'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'
import { OPERATIONS } from '../server/services/agent/operations'
import { CORE_MCP_TOOL_NAMES, DEFAULT_TOOL_GROUPS, TOOL_GROUPS, parseToolGroups, requestsEveryTool } from '../shared/agent/toolsets'
import { addToken, world } from './agent-helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })
const names = (tools: { name: string }[]) => tools.map((t) => t.name)

describe('tool groups', () => {
  it('puts every site-management tool in a non-default group and every other tool in content', () => {
    const admin = new Set(ADMIN_OPERATIONS.map((o) => o.name))
    for (const o of OPERATIONS) expect(toolGroup(o) === 'content', o.name).toBe(!admin.has(o.name))
    for (const g of TOOL_GROUPS) expect(OPERATIONS.some((o) => toolGroup(o) === g), g).toBe(true)
  })

  it('reads the tools= value from the address', () => {
    expect(parseToolGroups(undefined)).toEqual({ mode: 'core', groups: [], unknown: [] })
    // "all" is not every group. The HTTP door rejects it before this runs.
    expect(requestsEveryTool('all')).toBe(true)
    expect(requestsEveryTool('ALL,site_admin')).toBe(true)
    expect(requestsEveryTool('site_admin')).toBe(false)
    expect(requestsEveryTool(undefined)).toBe(false)
    expect(parseToolGroups('all')).toEqual({ mode: 'groups', groups: ['content'], unknown: ['all'] })
    expect(parseToolGroups(TOOL_GROUPS.join(',')).groups).toEqual([...TOOL_GROUPS])
    expect(parseToolGroups('site_admin, Plugins').groups).toEqual(['content', 'site_admin', 'plugins'])
    expect(parseToolGroups(['design', 'nope'])).toEqual({ mode: 'groups', groups: ['content', 'design'], unknown: ['nope'] })
  })

  it('lists core discovery by default, content+helpers when asked, and every tool with no helpers when all groups are shown', () => {
    expect(names(toolList())).toEqual([...CORE_MCP_TOOL_NAMES, 'load_tools', 'call_tool'])
    const content = names(toolList(DEFAULT_TOOL_GROUPS))
    expect(content).toContain('edit_text')
    expect(content).toContain('list_ops')
    expect(content).not.toContain('update_settings')
    expect(content.slice(-2)).toEqual(['load_tools', 'call_tool'])
    expect(names(toolList([...TOOL_GROUPS]))).toEqual(OPERATIONS.map((o) => o.name))
    const some = names(toolList(['content', 'plugins']))
    expect(some).toContain('install_plugin')
    expect(some).not.toContain('invite_user')
    expect(some).toContain('load_tools')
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
