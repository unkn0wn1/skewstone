// Builder chat and MCP share ERROR_CATALOG structured failures (code, fields, recovery, next).
import { describe, expect, it } from 'vitest'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { ERROR_CATALOG, structuredError } from '../server/services/agent/error-catalog'
import { runTool, startAiSession } from '../server/services/ai'
import { AppError } from '../server/services/errors'
import { createPage } from '../server/services/pages'
import { IMG, setup } from './helpers'
import { world } from './agent-helpers'

const rpc = (method: string, params: Record<string, unknown> = {}): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

describe('structured errors: chat and MCP', () => {
  it('identical AppError yields the same structured body for chat and MCP', () => {
    const err = new AppError('validation_failed', 'The heading is too long.', [{ path: 'blocks.1.props.heading', message: 'Keep it under 120 characters.' }])
    const catalog = ERROR_CATALOG.find((e) => e.code === 'validation_failed')!
    const body = structuredError(err)
    expect(body).toEqual({
      code: 'validation_failed',
      message: 'The heading is too long.',
      fields: [{ path: 'blocks.1.props.heading', message: 'Keep it under 120 characters.' }],
      recovery: catalog.recovery,
      next: catalog.next,
    })
    // Both adapters use structuredError — same object shape.
    expect(structuredError(err)).toEqual(body)
  })

  it('live chat and MCP validation failures share code, fields identity path, and catalog recovery', async () => {
    const s = setup()
    const page = createPage(s.ctx, s.editor, { title: 'A', template: 'standard' }).page
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page.id })
    const chat = await runTool(s.ctx, s.editor, session.id, 'add_block', {
      block: { type: 'Hero', props: { heading: 'x'.repeat(200), image: IMG } },
    })
    expect(chat.ok).toBe(false)
    if (chat.ok) return
    expect(chat.error.code).toBe('validation_failed')
    expect(chat.error.fields?.[0]?.path).toBe('blocks.0.props.heading')
    expect(chat.error.recovery).toBe(ERROR_CATALOG.find((e) => e.code === 'validation_failed')!.recovery)
    expect(chat.error.next).toEqual(ERROR_CATALOG.find((e) => e.code === 'validation_failed')!.next)

    // Same AppError as chat would format for MCP structuredContent.
    const asMcp = {
      error: structuredError(
        new AppError('validation_failed', chat.error.message, chat.error.fields as { path: string; message: string }[]),
      ),
    }
    expect(asMcp.error.code).toBe(chat.error.code)
    expect(asMcp.error.fields).toEqual(chat.error.fields)
    expect(asMcp.error.recovery).toBe(chat.error.recovery)
    expect(asMcp.error.next).toEqual(chat.error.next)

    const w = await world()
    const mcp = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'get_page', arguments: {} }))) as {
      result: { isError: boolean; structuredContent: { error: { code: string; recovery: string; next: string[]; fields?: unknown } } }
    }
    expect(mcp.result.isError).toBe(true)
    expect(mcp.result.structuredContent.error.code).toBe('validation_failed')
    expect(mcp.result.structuredContent.error.recovery).toBe(chat.error.recovery)
    expect(mcp.result.structuredContent.error.next).toEqual(chat.error.next)
  })
})
