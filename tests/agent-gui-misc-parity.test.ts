// can() parity for releases: GUI invoke vs MCP.
import { describe, expect, it } from 'vitest'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { createAgentToken, authenticateAgent } from '../server/services/agent/tokens'
import { AppError } from '../server/services/errors'
import { setup } from './helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

async function codeOf(fn: () => unknown): Promise<string> {
  try {
    await fn()
    return 'ok'
  } catch (e) {
    if (e instanceof AppError) return e.code
    throw e
  }
}

async function mcpCode(ctx: ReturnType<typeof setup>['ctx'], agent: ReturnType<typeof authenticateAgent>, name: string, args: Record<string, unknown> = {}) {
  const res = (await handleRpc(ctx, agent, rpc('tools/call', { name, arguments: args }))) as {
    result: { isError: boolean; structuredContent?: { error?: { code?: string } } }
  }
  if (!res.result.isError) return 'ok'
  return res.result.structuredContent?.error?.code ?? 'error'
}

describe('GUI ↔ MCP can() parity (releases / agent audit)', () => {
  it('admin may list_releases on both surfaces; publisher is forbidden on both', async () => {
    const s = setup()
    const adminTok = createAgentToken(s.ctx, s.admin, { name: 'Admin rel', access: 'draft', rules: [] })
    const adminAgent = authenticateAgent(s.ctx, adminTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub rel', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_releases', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, adminAgent, 'list_releases')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_releases', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'list_releases')).toBe('forbidden')
  })

  it('admin may list_agent_audit on both surfaces; publisher is forbidden on both', async () => {
    const s = setup()
    const adminAgent = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.admin, { name: 'Admin audit', access: 'read', rules: [] }).secret, null)
    const pubAgent = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.publisher, { name: 'Pub audit', access: 'draft', rules: [] }).secret, null)
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_agent_audit', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, adminAgent, 'list_agent_audit')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_agent_audit', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'list_agent_audit')).toBe('forbidden')
  })
})
