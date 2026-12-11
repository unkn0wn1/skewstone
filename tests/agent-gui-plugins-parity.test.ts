// can() parity for plugins: same role allowed or denied via GUI invoke and MCP.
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

describe('GUI ↔ MCP can() parity (plugins)', () => {
  it('editor may list_plugins on both surfaces; publisher is forbidden on both', async () => {
    const s = setup()
    const editorTok = createAgentToken(s.ctx, s.editor, { name: 'Editor plugins', access: 'draft', rules: [] })
    const editorAgent = authenticateAgent(s.ctx, editorTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub plugins', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'list_plugins', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, editorAgent, 'list_plugins')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_plugins', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'list_plugins')).toBe('forbidden')
  })

  it('publisher may not set_component_style or remove_plugin; editor may set_component_style', async () => {
    const s = setup()
    const editorTok = createAgentToken(s.ctx, s.editor, { name: 'Editor style', access: 'draft', rules: [] })
    const editorAgent = authenticateAgent(s.ctx, editorTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub style', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(
      await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'set_component_style', { type: 'Quote', css: 'blockquote { font-style: italic; }' })),
    ).toBe('forbidden')
    expect(
      await mcpCode(s.ctx, pubAgent, 'set_component_style', {
        type: 'Quote',
        css: 'blockquote { font-style: italic; }',
        reason: 'The owner asked for italic quotes.',
      }),
    ).toBe('forbidden')

    expect(
      await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'set_component_style', { type: 'Quote', css: 'blockquote { font-style: italic; }' })),
    ).toBe('ok')
    expect(
      await mcpCode(s.ctx, editorAgent, 'set_component_style', {
        type: 'Quote',
        css: 'blockquote { font-style: italic; }',
        reason: 'The owner asked for italic quotes.',
      }),
    ).toBe('ok')

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'remove_plugin', { plugin_id: 'missing' }))).toBe('forbidden')
    expect(
      await mcpCode(s.ctx, pubAgent, 'remove_plugin', { plugin_id: 'missing', reason: 'The owner asked to remove it.' }),
    ).toBe('forbidden')
  })
})
