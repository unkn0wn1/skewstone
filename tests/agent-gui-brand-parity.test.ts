// can() parity for brand / page types: same role allowed or denied via GUI invoke and MCP.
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

describe('GUI ↔ MCP can() parity (brand / page types)', () => {
  it('editor may get_brand and list_brand_versions on both surfaces; publisher is forbidden on list_brand_versions', async () => {
    const s = setup()
    const editorTok = createAgentToken(s.ctx, s.editor, { name: 'Editor brand', access: 'draft', rules: [] })
    const editorAgent = authenticateAgent(s.ctx, editorTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub brand', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'get_brand', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, editorAgent, 'get_brand')).toBe('ok')
    // Agent get_brand uses page.read (publisher OK); GUI now matches.
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'get_brand', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, pubAgent, 'get_brand')).toBe('ok')

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'list_brand_versions', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, editorAgent, 'list_brand_versions')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_brand_versions', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'list_brand_versions')).toBe('forbidden')
  })

  it('publisher may not edit_brand or define_page_type on either surface; editor may', async () => {
    const s = setup()
    const editorTok = createAgentToken(s.ctx, s.editor, { name: 'Editor edit', access: 'draft', rules: [] })
    const editorAgent = authenticateAgent(s.ctx, editorTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub edit', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    const brand = invoke(s.ctx, guiPrincipal(s.editor), 'get_brand', {}) as { revision: number; doc: Record<string, unknown> }
    expect(
      await codeOf(() =>
        invoke(s.ctx, guiPrincipal(s.publisher), 'edit_brand', {
          baseRevision: brand.revision,
          ops: [{ op: 'replace', doc: brand.doc }],
        }),
      ),
    ).toBe('forbidden')
    expect(
      await mcpCode(s.ctx, pubAgent, 'edit_brand', {
        set: { customCss: 'a { color: red; }' },
        reason: 'The owner asked to tweak brand CSS.',
      }),
    ).toBe('forbidden')

    expect(
      await codeOf(() =>
        invoke(s.ctx, guiPrincipal(s.editor), 'edit_brand', {
          baseRevision: brand.revision,
          ops: [{ op: 'replace', doc: { ...brand.doc, customCss: 'a { color: blue; }' } }],
        }),
      ),
    ).toBe('ok')
    expect(
      await mcpCode(s.ctx, editorAgent, 'edit_brand', {
        set: { customCss: 'a { color: green; }' },
        reason: 'The owner asked to tweak brand CSS.',
      }),
    ).toBe('ok')

    expect(
      await codeOf(() =>
        invoke(s.ctx, guiPrincipal(s.publisher), 'define_page_type', {
          key: 'pub-denied',
          rules: { label: 'Denied', allowedBlocks: ['RichText'] },
        }),
      ),
    ).toBe('forbidden')
    expect(
      await mcpCode(s.ctx, pubAgent, 'define_page_type', {
        key: 'pub-denied-mcp',
        rules: { label: 'Denied', allowed_blocks: ['RichText'] },
        reason: 'The owner asked for a new page type.',
      }),
    ).toBe('forbidden')

    expect(
      await codeOf(() =>
        invoke(s.ctx, guiPrincipal(s.editor), 'define_page_type', {
          key: 'editor-ok',
          rules: { label: 'Editor OK', allowedBlocks: ['RichText'] },
        }),
      ),
    ).toBe('ok')
    expect(
      await mcpCode(s.ctx, editorAgent, 'define_page_type', {
        key: 'editor-ok-mcp',
        rules: { label: 'Editor OK MCP', allowed_blocks: ['RichText'] },
        reason: 'The owner asked for a new page type.',
      }),
    ).toBe('ok')
  })
})
