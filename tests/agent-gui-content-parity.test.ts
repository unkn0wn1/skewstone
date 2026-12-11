// can() parity for pages list/create/publish: same role allowed or denied via GUI invoke and MCP where an MCP twin exists.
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

describe('GUI ↔ MCP can() parity (pages content)', () => {
  it('publisher may list_pages and create_page on both surfaces', async () => {
    const s = setup()
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub pages', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_pages', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, pubAgent, 'list_pages')).toBe('ok')

    expect(
      await codeOf(() =>
        invoke(s.ctx, guiPrincipal(s.publisher), 'create_page', { title: 'GUI page', template: 'standard', slug: 'gui-page-parity' }),
      ),
    ).toBe('ok')
    expect(
      await mcpCode(s.ctx, pubAgent, 'create_page', {
        title: 'MCP page',
        page_type: 'standard',
        slug: 'mcp-page-parity',
        reason: 'The owner asked for a new page for parity.',
      }),
    ).toBe('ok')
  })

  it('admin may list_agent_changes; publisher is forbidden (GUI-only admin surface)', async () => {
    const s = setup()
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_agent_changes', {}))).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_agent_changes', {}))).toBe('forbidden')
  })

  it('publisher may publish_page; editor may list_reviews', async () => {
    const s = setup()
    const { createPage } = await import('../server/services/pages')
    const page = createPage(s.ctx, s.publisher, { title: 'Publish me', template: 'standard', slug: 'publish-me-parity' }).page
    expect(
      await codeOf(() =>
        invoke(s.ctx, guiPrincipal(s.publisher), 'publish_page', {
          page_id: page.id,
          overrideReason: 'Needed so parity can publish a draft page.',
        }),
      ),
    ).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'list_reviews', {}))).toBe('ok')
  })
})
