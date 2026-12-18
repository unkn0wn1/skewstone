// can() parity for settings/users/tokens: same role allowed or denied via GUI invoke and MCP.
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
    result: { isError: boolean; structuredContent?: { error?: { code?: string } }; content?: { text: string }[] }
  }
  if (!res.result.isError) return 'ok'
  return res.result.structuredContent?.error?.code ?? 'error'
}

describe('GUI ↔ MCP can() parity (settings / users / tokens)', () => {
  it('admin may get_settings and list_users on both surfaces; publisher is forbidden on both', async () => {
    const s = setup()
    const adminTok = createAgentToken(s.ctx, s.admin, { name: 'Admin parity', access: 'draft', rules: [] })
    const adminAgent = authenticateAgent(s.ctx, adminTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub parity', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'get_settings', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, adminAgent, 'get_settings')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'get_settings', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'get_settings')).toBe('forbidden')

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_users', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, adminAgent, 'list_users')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_users', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'list_users')).toBe('forbidden')

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_tokens', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, adminAgent, 'list_tokens')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_tokens', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'list_tokens')).toBe('forbidden')
  })

  it('update_settings and invite_user deny publisher identically on GUI and MCP', async () => {
    const s = setup()
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub write', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(
      await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'update_settings', { titlePattern: '{page} | {site}' })),
    ).toBe('forbidden')
    expect(
      await mcpCode(s.ctx, pubAgent, 'update_settings', {
        patch: { title_pattern: '{page} | {site}' },
        reason: 'The owner asked to change the title pattern.',
      }),
    ).toBe('forbidden')

    expect(
      await codeOf(() =>
        invoke(s.ctx, guiPrincipal(s.publisher), 'invite_user', {
          email: 'new@example.org',
          name: 'New',
          role: 'designer',
        }),
      ),
    ).toBe('forbidden')
    expect(
      await mcpCode(s.ctx, pubAgent, 'invite_user', {
        email: 'new@example.org',
        name: 'New',
        role: 'designer',
        reason: 'The owner asked to invite New.',
      }),
    ).toBe('forbidden')
  })
})
