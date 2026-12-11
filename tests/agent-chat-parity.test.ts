// Same page edit via chat and MCP → identical draft; audits differ only in via.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { auditEvents } from '../server/db/schema'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { withComponentDefaults } from '../server/services/components'
import { runTool, startAiSession } from '../server/services/ai'
import { createPage, getPage } from '../server/services/pages'
import { world } from './agent-helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

function stripBlockIds(doc: { title: string; blocks: { type: string; props: Record<string, unknown> }[] }) {
  return {
    title: doc.title,
    blocks: doc.blocks.map((b) => ({ type: b.type, props: b.props })),
  }
}

describe('chat ↔ MCP edit parity', () => {
  it('add_block via chat and add_component via MCP yield the same draft; audits differ only in via', async () => {
    const w = await world()
    const props = { text: 'Keep them warm this winter' }
    const expectedProps = withComponentDefaults(w.ctx, 'Quote', props)

    const chatPage = createPage(w.ctx, w.editor, { title: 'Parity page', template: 'standard', slug: 'parity-chat' }).page
    const mcpPage = createPage(w.ctx, w.editor, { title: 'Parity page', template: 'standard', slug: 'parity-mcp' }).page
    expect(getPage(w.ctx, chatPage.id).doc.blocks).toEqual([])
    expect(getPage(w.ctx, mcpPage.id).doc.blocks).toEqual([])

    const session = startAiSession(w.ctx, w.editor, { taskType: 'page_edit', targetId: chatPage.id })
    const chat = await runTool(w.ctx, w.editor, session.id, 'add_block', { block: { type: 'Quote', props } })
    expect(chat.ok).toBe(true)
    if (!chat.ok) return
    expect((chat.result as { blocks: { type: string }[] }).blocks.some((b) => b.type === 'Quote')).toBe(true)

    const mcp = (await handleRpc(
      w.ctx,
      w.agent,
      rpc('tools/call', {
        name: 'add_component',
        arguments: { page_id: mcpPage.id, type: 'Quote', props, reason: 'The owner asked for a quote on the page.' },
      }),
    )) as { result: { isError: boolean; structuredContent: { result: { sections_now: { type: string }[] } } } }
    expect(mcp.result.isError).toBe(false)
    expect(mcp.result.structuredContent.result.sections_now.some((b) => b.type === 'Quote')).toBe(true)

    const chatDoc = getPage(w.ctx, chatPage.id).doc
    const mcpDoc = getPage(w.ctx, mcpPage.id).doc
    expect(stripBlockIds(chatDoc)).toEqual(stripBlockIds(mcpDoc))
    expect(chatDoc.blocks.find((b) => b.type === 'Quote')!.props).toEqual(expectedProps)

    const pageEdits = w.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'page.edited')).all()
    const chatEdit = pageEdits.find((e) => e.targetId === chatPage.id)!
    const mcpEdit = pageEdits.find((e) => e.targetId === mcpPage.id)!
    expect(chatEdit).toBeTruthy()
    expect(mcpEdit).toBeTruthy()
    // Same page.edited payload (ops + revision); ownership/via differ only.
    expect((chatEdit.details as { ops: string[]; revision: number }).ops).toEqual((mcpEdit.details as { ops: string[] }).ops)
    expect((chatEdit.details as { revision: number }).revision).toBe((mcpEdit.details as { revision: number }).revision)
    expect(chatEdit.actorType).toBe('ai')
    expect(mcpEdit.actorType).toBe('agent')
    expect((mcpEdit.details as { agent?: unknown }).agent).toBeTruthy()
    expect((chatEdit.details as { agent?: unknown }).agent).toBeUndefined()

    const chatTool = w.ctx.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'ai.tool'))
      .all()
      .find((e) => (e.details as { tool?: string })?.tool === 'add_block')
    expect(chatTool?.details).toMatchObject({ tool: 'add_block', via: 'chat' })
  })
})
