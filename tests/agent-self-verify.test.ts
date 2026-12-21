// run_checks + preview_screenshot as OPERATIONS; MCP after a draft edit.
import { mkdtempSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { chatPrincipal, invoke, OPERATIONS } from '../server/services/agent/operations'
import { startAiSession, runTool } from '../server/services/ai'
import { setPreviewCamera } from '../server/services/preview-camera'
import { applyPageOps, createPage } from '../server/services/pages'
import { publishPage, publishSitePart } from '../server/services/publish-now'
import { createSitePart, editSitePart } from '../server/services/site-parts'
import { defaultSitePartDoc, type FooterDoc, type HeaderDoc } from '../shared/site-parts'
import { richTextFromParagraphs } from '../shared/richtext'
import { callOperation, drain, world } from './agent-helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

describe('self-verify operations', () => {
  let shotHtml = ''
  beforeEach(() => {
    shotHtml = ''
    setPreviewCamera(async (html, width) => {
      shotHtml = html
      const raw = Buffer.alloc(width * 8 * 3)
      for (let i = 0; i < raw.length; i++) raw[i] = (i * 17) % 251
      return sharp(raw, { raw: { width, height: 8, channels: 3 } }).png().toBuffer()
    })
  })
  afterEach(() => setPreviewCamera(null))
  it('registers run_checks and preview_screenshot as content read ops', () => {
    for (const name of ['run_checks', 'preview_screenshot']) {
      const o = OPERATIONS.find((x) => x.name === name)!
      expect(o.level).toBe('read')
      expect(o.allowChat).toBe(true)
      expect(o.runChat).toBeTypeOf('function')
    }
  })

  it('MCP: draft edit then run_checks (findings) and preview_screenshot (image ref)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-agent-preview-'))
    const w = await world()
    const ctx = { ...w.ctx, filesDir: dir }

    const edit = (await handleRpc(ctx, w.agent, rpc('tools/call', {
      name: 'edit_text',
      arguments: { path: '/events', find: 'Events', replace: 'Our events', reason: 'The owner asked to rename the heading.' },
    }))) as any
    expect(edit.result.isError).toBe(false)
    const changeId = edit.result.structuredContent.change.id as string
    expect(changeId).toMatch(/^chg_/)

    const checks = (await handleRpc(ctx, w.agent, rpc('tools/call', {
      name: 'run_checks',
      arguments: { change_id: changeId },
    }))) as any
    expect(checks.result.isError).toBe(false)
    const findings = checks.result.structuredContent
    expect(findings.change_id).toBe(changeId)
    expect(findings.pages?.length).toBeGreaterThan(0)
    expect(Array.isArray(findings.blocking)).toBe(true)
    expect(Array.isArray(findings.warnings)).toBe(true)

    const shot = (await handleRpc(ctx, w.agent, rpc('tools/call', {
      name: 'preview_screenshot',
      arguments: { change_id: changeId, device: 'desktop' },
    }))) as any
    expect(shot.result.isError).toBe(false)
    const preview = shot.result.structuredContent
    expect(preview.kind).toBe('render')
    expect(shotHtml).toContain('Our events')
    expect(shotHtml).not.toContain('schematic preview')
    expect(preview.change_id).toBe(changeId)
    expect(preview.images).toHaveLength(1)
    expect(preview.images[0].mime).toBe('image/webp')
    expect(preview.images[0].width).toBe(1280)
    expect(preview.images[0].bytes).toBeGreaterThan(100)
    expect(preview.images[0].data).toBeTruthy()
    expect(Buffer.from(preview.images[0].data, 'base64').length).toBe(preview.images[0].bytes)
    const picture = shot.result.content.find((b: { type: string }) => b.type === 'image')
    expect(picture).toMatchObject({ mimeType: 'image/webp', data: preview.images[0].data })
    expect(preview.images[0].path).toBeTruthy()
    expect(existsSync(join(dir, preview.images[0].path))).toBe(true)
    const meta = await sharp(readFileSync(join(dir, preview.images[0].path))).metadata()
    expect(meta.format).toBe('webp')
  })

  it('chat run_checks and preview_screenshot go through invoke (same op)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-chat-preview-'))
    const w = await world()
    const ctx = { ...w.ctx, filesDir: dir }
    const session = startAiSession(ctx, w.editor, { taskType: 'page_edit', targetId: w.pageId })

    const viaInvoke = invoke(ctx, chatPrincipal(w.editor, session.id), 'run_checks', {}) as any
    expect(viaInvoke.page_id).toBe(w.pageId)
    expect(Array.isArray(viaInvoke.blocking)).toBe(true)

    const viaChat = await runTool(ctx, w.editor, session.id, 'run_checks', {})
    expect(viaChat.ok).toBe(true)
    if (!viaChat.ok) return
    expect(viaChat.result).toMatchObject({ page_id: w.pageId })

    const shot = await runTool(ctx, w.editor, session.id, 'preview_screenshot', { device: 'mobile' })
    expect(shot.ok).toBe(true)
    if (!shot.ok) return
    const result = shot.result as { kind: string; images: { width: number; path: string }[] }
    expect(result.kind).toBe('render')
    expect(result.images.map((i) => i.width)).toEqual([390])
    expect(existsSync(join(dir, result.images[0]!.path))).toBe(true)
  })

  it('photographs a change with its draft footer and its other new pages', async () => {
    const w = await world()
    const footerId = createSitePart(w.ctx, 'footer', 'footer', 'Footer')
    const published = defaultSitePartDoc('footer') as FooterDoc
    published.text = richTextFromParagraphs(['The live footer stays'])
    editSitePart(w.ctx, w.admin, footerId, 0, published)
    publishSitePart(w.ctx, w.admin, footerId)
    await drain(w)

    const call = (name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any
    const text = (s: string) => ({ type: 'RichText', props: { content: richTextFromParagraphs([s]) } })
    const built = call('create_pages', {
      reason: 'The owner asked for a visit page and an adopt page.',
      pages: [
        { title: 'Visit us', page_type: 'standard', slug: 'visit', menu: { label: 'Visit' }, sections: [text('Come and see the dogs.')] },
        { title: 'Adopt', page_type: 'standard', slug: 'adopt', menu: { label: 'Adopt' }, sections: [text('Find a dog.')] },
      ],
    })
    const changeId = built.change.id as string
    call('set_footer', { change_id: changeId, text_markdown: 'The draft footer is ready', reason: 'The owner asked for new footer words.' })

    const shot = (await handleRpc(w.ctx, w.agent, rpc('tools/call', {
      name: 'preview_screenshot',
      arguments: { change_id: changeId, path: '/visit', device: 'desktop' },
    }))) as any
    expect(shot.result.isError).toBe(false)
    const changeHtml = shotHtml
    expect(changeHtml).toContain('Come and see the dogs.')
    expect(changeHtml).toContain('The draft footer is ready')
    expect(changeHtml).not.toContain('The live footer stays')
    expect(changeHtml).toContain('href="/adopt"')
    expect(changeHtml).toContain('>Adopt<')

    const plain = (await handleRpc(w.ctx, w.agent, rpc('tools/call', {
      name: 'preview_screenshot',
      arguments: { path: '/visit', device: 'desktop' },
    }))) as any
    expect(plain.result.isError).toBe(false)
    expect(shotHtml).toContain('Come and see the dogs.')
    expect(shotHtml).toContain('The draft footer is ready')
    expect(shotHtml).not.toContain('The live footer stays')
    expect(shotHtml).not.toContain('href="/adopt"')
    expect(plain.result.structuredContent.note).toContain('the draft footer')
    expect(plain.result.structuredContent.note).toContain('not live yet')
  })

  it('photographs / when a change only drafts the header or footer', async () => {
    const w = await world()
    const { page: home } = createPage(w.ctx, w.editor, { title: 'Home', template: 'standard', slug: '' })
    applyPageOps(w.ctx, w.editor, home.id, 0, [
      { op: 'add_block', block: { type: 'RichText', props: { content: richTextFromParagraphs(['Welcome home']) } } },
    ])
    publishPage(w.ctx, w.admin2, home.id)
    const headerId = createSitePart(w.ctx, 'header', 'header', 'Header')
    const header = defaultSitePartDoc('header') as HeaderDoc
    header.cta = { label: 'Live give', target: { type: 'url', url: 'https://example.org/live' } }
    editSitePart(w.ctx, w.admin, headerId, 0, header)
    publishSitePart(w.ctx, w.admin, headerId)
    const footerId = createSitePart(w.ctx, 'footer', 'footer', 'Footer')
    const footer = defaultSitePartDoc('footer') as FooterDoc
    footer.text = richTextFromParagraphs(['The live footer stays'])
    editSitePart(w.ctx, w.admin, footerId, 0, footer)
    publishSitePart(w.ctx, w.admin, footerId)
    await drain(w)

    const call = (name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any
    const reason = 'The owner asked for new header and footer words.'
    const edited = call('set_header', { button: { label: 'Draft give', url: 'https://example.org/draft' }, reason })
    const changeId = edited.change.id as string
    call('set_footer', { change_id: changeId, text_markdown: 'The shelter footer draft', reason })

    const shoot = async (args: Record<string, unknown>) =>
      (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'preview_screenshot', arguments: { device: 'desktop', ...args } }))) as any

    const homeShot = await shoot({ change_id: changeId })
    expect(homeShot.result.isError).toBe(false)
    expect(homeShot.result.structuredContent.change_id).toBe(changeId)
    expect(shotHtml).toContain('Welcome home')
    expect(shotHtml).toContain('Draft give')
    expect(shotHtml).toContain('The shelter footer draft')
    expect(shotHtml).not.toContain('Live give')
    expect(shotHtml).not.toContain('The live footer stays')
    expect(homeShot.result.structuredContent.note).toContain('the draft header')
    expect(homeShot.result.structuredContent.note).toContain('the draft footer')

    const explicitHome = await shoot({ change_id: changeId, path: '/' })
    expect(explicitHome.result.isError).toBe(false)
    expect(shotHtml).toContain('Welcome home')
    expect(shotHtml).toContain('Draft give')

    const eventsShot = await shoot({ change_id: changeId, path: '/events' })
    expect(eventsShot.result.isError).toBe(false)
    expect(shotHtml).toContain('>Events<')
    expect(shotHtml).toContain('Draft give')
    expect(shotHtml).toContain('The shelter footer draft')
    expect(shotHtml).not.toContain('Welcome home')

    const checks = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'run_checks', arguments: { change_id: changeId } }))) as any
    expect(checks.result.isError).toBe(true)
    expect(checks.result.content[0].text).toContain('This change has no page drafts to check')
    const checksPath = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'run_checks', arguments: { change_id: changeId, path: '/' } }))) as any
    expect(checksPath.result.isError).toBe(true)
    expect(checksPath.result.content[0].text).toContain('is not part of change')

    const menu = call('add_menu_item', { label: 'Clinic', url: '/events', reason })
    const menuShot = await shoot({ change_id: menu.change.id })
    expect(menuShot.result.isError).toBe(true)
    expect(menuShot.result.content[0].text).toContain('This change has no page drafts to check')

    const pageEdit = call('edit_text', { path: '/events', find: 'Events', replace: 'Our events', reason })
    const foreign = await shoot({ change_id: pageEdit.change.id, path: '/' })
    expect(foreign.result.isError).toBe(true)
    expect(foreign.result.content[0].text).toContain('Page / is not part of change')
  })
})
