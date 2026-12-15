import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { changes, mediaCrops, templates, versions } from '../server/db/schema'
import { runTool, startAiSession } from '../server/services/ai'
import { listBlockAiSummaries } from '../shared/ai/block-guide'
import { previewProps } from '../shared/agent/content'
import { agentSections } from '../shared/agent/page-sections'
import { createDefaultRegistry, type StoredBlock } from '../shared/blocks/registry'
import { diffPages, type BlockChange, type PageDiff } from '../shared/diff'
import { findBlock } from '../shared/ops-columns'
import { emptyPageDoc, type PageDoc } from '../shared/page'
import type { TemplateRules } from '../shared/templates'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { applyPageOps, createPage, getPage, readDoc, requirePage } from '../server/services/pages'
import { uploadMedia } from '../server/services/media'
import { publishPage } from '../server/services/publish-now'
import { callOperation, drain } from './agent-helpers'
import { setup } from './helpers'

const REASON = 'The owner asked for this change.'
const HREF = 'https://partner.example.org/winter'
const NEXT = 'https://partner.example.org/spring'

const linked = {
  type: 'doc',
  content: [{
    type: 'paragraph',
    content: [
      { type: 'text', text: 'Read the ' },
      { type: 'text', text: 'story', marks: [{ type: 'link', href: HREF }] },
      { type: 'text', text: ' here.' },
    ],
  }],
}

function page(blocks: StoredBlock[], title = 'Page'): PageDoc {
  const doc = emptyPageDoc(title)
  doc.blocks = blocks
  return doc
}

function quote(id: string, text = 'Hello'): StoredBlock {
  return { id, type: 'Quote', v: 1, props: { text, attribution: 'A volunteer' } }
}

function columns(id: string, slots: { align?: string; blocks: StoredBlock[] }[], extra: Record<string, unknown> = {}): StoredBlock {
  return {
    id,
    type: 'Columns',
    v: 1,
    props: {
      ratio: '1:1',
      gap: 'small',
      stack: slots.map((_, index) => index),
      ...extra,
      columns: slots.map((slot) => ({ align: slot.align ?? 'top', blocks: slot.blocks })),
    },
  }
}

function ofKind(diff: PageDiff, kind: BlockChange['kind']) {
  return diff.blocks.filter((change) => change.kind === kind)
}

function columnsSite() {
  const s = setup()
  s.ctx.registry = createDefaultRegistry()
  s.runtime.registry = s.ctx.registry
  const pack = s.ctx.db.select().from(templates).where(eq(templates.siteId, s.ctx.siteId)).all().find((row) => row.key === 'standard')
  const version = s.ctx.db.select().from(versions).where(eq(versions.id, pack!.publishedVersionId!)).get()
  const rules = version!.doc as TemplateRules
  s.ctx.db.update(versions).set({ doc: { ...rules, allowedBlocks: [...rules.allowedBlocks, 'Columns'] } }).where(eq(versions.id, version!.id)).run()
  const made = createAgentToken(s.ctx, s.admin, { name: 'Columns reader', access: 'draft', rules: [] })
  return { ...s, agent: authenticateAgent(s.ctx, made.secret, null) }
}

const call = (s: ReturnType<typeof columnsSite>, name: string, input: Record<string, unknown>) => callOperation(s.ctx, s.agent, name, input) as any

async function undoLive(s: ReturnType<typeof columnsSite>, changeId: string) {
  await call(s, 'publish_change', { change_id: changeId })
  await drain(s)
  await call(s, 'undo_change', { change_id: changeId, reason: 'The owner asked to put it back.' })
  await drain(s)
}

function childText(s: ReturnType<typeof columnsSite>, pageId: string, blockId: string): string {
  const doc = readDoc(s.ctx, requirePage(s.ctx, pageId).draftVersionId!)
  const block = findBlock(doc, blockId)?.block
  return JSON.stringify(block?.props ?? {})
}

describe('diffPages sees each child', () => {
  const left = quote('b_left01', 'Left')
  const right = quote('b_right1', 'Right')
  const third = quote('b_third1', 'Third')

  it('reports a child added, removed or changed, and not a columns prop on the parent', () => {
    const before = page([columns('b_cols01', [{ blocks: [left] }, { blocks: [] }])])
    const added = diffPages(before, page([columns('b_cols01', [{ blocks: [left, right] }, { blocks: [] }])]))
    expect(ofKind(added, 'added')).toEqual([{ kind: 'added', blockId: 'b_right1', type: 'Quote' }])
    expect(added.blocks.some((change) => change.kind === 'changed' && change.fields.includes('columns'))).toBe(false)

    const removed = diffPages(page([columns('b_cols01', [{ blocks: [left, right] }, { blocks: [] }])]), before)
    expect(ofKind(removed, 'removed')).toEqual([{ kind: 'removed', blockId: 'b_right1', type: 'Quote' }])
    expect(removed.blocks.some((change) => change.kind === 'changed')).toBe(false)

    const changed = diffPages(before, page([columns('b_cols01', [{ blocks: [quote('b_left01', 'Edited')] }, { blocks: [] }])]))
    expect(changed.blocks).toEqual([{ kind: 'changed', blockId: 'b_left01', type: 'Quote', fields: ['text'] }])
  })

  it('reports a move within a column and a move between columns with the column indexes', () => {
    const within = diffPages(
      page([columns('b_cols01', [{ blocks: [left, right] }, { blocks: [] }])]),
      page([columns('b_cols01', [{ blocks: [right, left] }, { blocks: [] }])]),
    )
    expect(ofKind(within, 'moved')).toEqual([
      { kind: 'moved', blockId: 'b_right1', type: 'Quote', from: 1, to: 0, fromColumn: 0, toColumn: 0 },
      { kind: 'moved', blockId: 'b_left01', type: 'Quote', from: 0, to: 1, fromColumn: 0, toColumn: 0 },
    ])
    expect(within.blocks.some((change) => change.kind === 'changed')).toBe(false)

    const across = diffPages(
      page([columns('b_cols01', [{ blocks: [left, right] }, { blocks: [third] }])]),
      page([columns('b_cols01', [{ blocks: [left] }, { blocks: [right, third] }])]),
    )
    expect(across.blocks).toEqual([
      { kind: 'moved', blockId: 'b_right1', type: 'Quote', from: 1, to: 0, fromColumn: 0, toColumn: 1 },
    ])
  })

  it('reports ratio, gap, stack and align on the parent only', () => {
    const base = columns('b_cols01', [{ blocks: [left] }, { align: 'middle', blocks: [right] }])
    const ratio = diffPages(page([base]), page([columns('b_cols01', [{ blocks: [left] }, { align: 'middle', blocks: [right] }], { ratio: '2:1' })]))
    expect(ratio.blocks).toEqual([{ kind: 'changed', blockId: 'b_cols01', type: 'Columns', fields: ['ratio'] }])

    const gap = diffPages(page([base]), page([columns('b_cols01', [{ blocks: [left] }, { align: 'middle', blocks: [right] }], { gap: 'large' })]))
    expect(gap.blocks).toEqual([{ kind: 'changed', blockId: 'b_cols01', type: 'Columns', fields: ['gap'] }])

    const stack = diffPages(page([base]), page([columns('b_cols01', [{ blocks: [left] }, { align: 'middle', blocks: [right] }], { stack: [1, 0] })]))
    expect(stack.blocks).toEqual([{ kind: 'changed', blockId: 'b_cols01', type: 'Columns', fields: ['stack'] }])

    const align = diffPages(page([base]), page([columns('b_cols01', [{ align: 'bottom', blocks: [left] }, { align: 'middle', blocks: [right] }])]))
    expect(align.blocks).toEqual([{ kind: 'changed', blockId: 'b_cols01', type: 'Columns', fields: ['align'] }])
  })

  it('keeps a page without columns on the old move shape', () => {
    const swapped = diffPages(page([left, right]), page([right, left]))
    expect(swapped.blocks).toEqual([
      { kind: 'moved', blockId: 'b_right1', type: 'Quote', from: 1, to: 0 },
      { kind: 'moved', blockId: 'b_left01', type: 'Quote', from: 0, to: 1 },
    ])
    for (const change of swapped.blocks) {
      expect(change).not.toHaveProperty('fromColumn')
      expect(change).not.toHaveProperty('toColumn')
    }
  })
})

describe('get_page, list_components and child edits', () => {
  function build(s: ReturnType<typeof columnsSite>) {
    const { page: row } = createPage(s.ctx, s.editor, { title: 'Side by side', template: 'standard', slug: 'side-by-side' })
    applyPageOps(s.ctx, s.editor, row.id, 0, [{
      op: 'add_block',
      block: {
        id: 'b_top01',
        type: 'Divider',
        props: {},
      },
    }, {
      op: 'add_block',
      block: {
        id: 'b_cols01',
        type: 'Columns',
        props: {
          ratio: '1:1',
          gap: 'medium',
          stack: [1, 0],
          background: 'warm',
          columns: [
            {
              align: 'bottom',
              blocks: [
                { id: 'b_quotea', type: 'Quote', props: { text: 'Left first', attribution: 'Ada' } },
                { id: 'b_rich01', type: 'RichText', props: { content: linked } },
              ],
            },
            { align: 'middle', blocks: [{ id: 'b_quotec', type: 'Quote', props: { text: 'Right only', attribution: 'Cleo' } }] },
          ],
        },
      },
    }, {
      op: 'add_block',
      block: { id: 'b_end001', type: 'Divider', props: {} },
    }])
    return row.id
  }

  it('returns each child once, in stack order, and leaves a page without columns unchanged', () => {
    const s = columnsSite()
    const pageId = build(s)
    const reply = call(s, 'get_page', { page_id: pageId })
    const sections = reply.sections as {
      block_id: string
      index: number
      type: string
      parent_id?: string
      column?: number
      preview: string
      props: Record<string, unknown>
      rich_text: { markdown: string }[]
      links: { href: string }[]
    }[]
    expect(sections.map((section) => section.block_id)).toEqual(['b_top01', 'b_cols01', 'b_quotec', 'b_quotea', 'b_rich01', 'b_end001'])
    expect(new Set(sections.map((section) => section.block_id)).size).toBe(sections.length)

    const container = sections[1]!
    expect(container.preview).toBe('1:1, 3 sections')
    expect(container.props).toEqual({
      ratio: '1:1',
      gap: 'medium',
      stack: [1, 0],
      columns: [
        { align: 'bottom', block_ids: ['b_quotea', 'b_rich01'] },
        { align: 'middle', block_ids: ['b_quotec'] },
      ],
      background: 'warm',
    })
    expect(JSON.stringify(container.props)).not.toContain('Left first')
    expect(JSON.stringify(container.props)).not.toContain(HREF)
    expect(container.rich_text).toEqual([])
    expect(container.links).toEqual([])
    expect(container).not.toHaveProperty('parent_id')

    expect(sections[2]).toMatchObject({ block_id: 'b_quotec', parent_id: 'b_cols01', column: 1, index: 0, type: 'Quote' })
    expect(sections[3]).toMatchObject({ block_id: 'b_quotea', parent_id: 'b_cols01', column: 0, index: 0 })
    expect(sections[4]).toMatchObject({ block_id: 'b_rich01', parent_id: 'b_cols01', column: 0, index: 1 })
    expect(sections[4]!.rich_text[0]!.markdown).toContain('story')
    expect(sections[4]!.links.map((link) => link.href)).toEqual([HREF])
    expect(sections[2]!.preview).toContain('Right only')

    const plain = createPage(s.ctx, s.editor, { title: 'Plain', template: 'standard', slug: 'plain' }).page
    applyPageOps(s.ctx, s.editor, plain.id, 0, [{ op: 'add_block', block: { id: 'b_plain1', type: 'Quote', props: { text: 'Plain page', attribution: 'A volunteer' } } }])
    const stored = getPage(s.ctx, plain.id).doc.blocks[0]!
    const alone = call(s, 'get_page', { page_id: plain.id }).sections[0]
    expect(Object.keys(alone)).toEqual(['block_id', 'index', 'type', 'label', 'preview', 'props', 'rich_text', 'links', 'custom_css'])
    expect(alone.props).toEqual(stored.props)
    expect(alone.preview).toBe(previewProps(stored.props))
    expect(alone).not.toHaveProperty('parent_id')
  })

  it('lists Columns fields without every child schema, and the guide rides that result', () => {
    const s = columnsSite()
    const summary = call(s, 'list_components', { detail: 'summary' }).components.find((row: { type: string }) => row.type === 'Columns')
    expect(summary.fields).toEqual(['ratio', 'gap', 'stack', 'columns*', 'background'])
    expect(summary.purpose).toMatch(/side by side/)
    expect(summary.group).toBe('Layout')
    const full = call(s, 'list_components', { detail: 'full', types: ['Columns'] }).components[0]
    const schema = JSON.stringify(full.props_schema)
    expect(schema).not.toContain('Hero')
    expect(schema).not.toContain('CallToAction')
    expect(schema).not.toContain('subheading')
    expect(full.fields_guidance).toMatch(/add_component/)
    expect(full.fields_guidance).toMatch(/column/)
    expect(full.fields_guidance).toMatch(/parent_id/)
    expect(listBlockAiSummaries().some((row) => row.type === 'Columns')).toBe(true)
  })

  it('searches, edits, inserts and rewrites a link on the child, and undo puts each back', async () => {
    const s = columnsSite()
    const pageId = build(s)
    publishPage(s.ctx, s.admin, pageId)
    await drain(s)
    const links = call(s, 'find_links', { url: HREF })
    expect(links.results).toEqual([
      expect.objectContaining({ block_id: 'b_rich01', block_type: 'RichText', parent_id: 'b_cols01', column: 0 }),
    ])
    const found = call(s, 'search_content', { query: 'Right only' })
    expect(found.results).toEqual([
      expect.objectContaining({ block_id: 'b_quotec', block_type: 'Quote', parent_id: 'b_cols01', column: 1, in_live: true }),
    ])
    expect(found.results.some((hit: { block_id: string }) => hit.block_id === 'b_cols01')).toBe(false)

    const edited = call(s, 'edit_text', { page_id: pageId, find: 'Right only', replace: 'Right side', reason: REASON })
    expect(childText(s, pageId, 'b_quotec')).toContain('Right side')
    await undoLive(s, edited.change.id)
    expect(childText(s, pageId, 'b_quotec')).toContain('Right only')

    const inserted = call(s, 'insert_rich_text', { page_id: pageId, block_id: 'b_rich01', markdown: 'More to read.', position: 'end', reason: REASON })
    expect(inserted.result.now_reads).toContain('More to read.')
    await undoLive(s, inserted.change.id)
    expect(childText(s, pageId, 'b_rich01')).not.toContain('More to read.')

    const replaced = call(s, 'replace_link', { page_id: pageId, url: HREF, new_url: NEXT, expected_matches: 1, reason: REASON })
    expect(replaced.result.links_changed).toBe(1)
    expect(childText(s, pageId, 'b_rich01')).toContain(NEXT)
    await undoLive(s, replaced.change.id)
    expect(childText(s, pageId, 'b_rich01')).toContain(HREF)

    const removed = call(s, 'remove_link', { page_id: pageId, url: HREF, expected_matches: 1, reason: REASON })
    expect(removed.result.links_removed).toBe(1)
    expect(childText(s, pageId, 'b_rich01')).not.toContain(HREF)
    expect(childText(s, pageId, 'b_rich01')).toContain('story')
    await undoLive(s, removed.change.id)
    expect(childText(s, pageId, 'b_rich01')).toContain(HREF)
  })

  it('crops a photo section inside a column, and undo drops the crop', async () => {
    const s = columnsSite()
    const dir = mkdtempSync(join(tmpdir(), 'sb-col-crop-'))
    const { media } = await uploadMedia(s.ctx, s.editor, { filename: 'field.jpg', data: await sharp({ create: { width: 960, height: 720, channels: 3, background: { r: 40, g: 120, b: 80 } } }).jpeg().toBuffer(), mediaDir: dir })
    const { page: row } = createPage(s.ctx, s.editor, { title: 'Photo', template: 'standard', slug: 'photo' })
    applyPageOps(s.ctx, s.editor, row.id, 0, [{
      op: 'add_block',
      block: {
        id: 'b_cols01',
        type: 'Columns',
        props: {
          columns: [
            {
              blocks: [{
                id: 'b_photo1',
                type: 'TextAndImage',
                props: {
                  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Beside the photo.' }] }] },
                  image: { media: media.id, alt: 'A green field' },
                },
              }],
            },
            { blocks: [] },
          ],
        },
      },
    }])
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: row.id })
    const proposed = await runTool(s.ctx, s.editor, session.id, 'crop_media', { mediaId: media.id, blockId: 'b_photo1' })
    expect(proposed.ok).toBe(true)
    if (!proposed.ok) return
    const result = proposed.result as { needsYou: string; ratio: string; rect: { x: number; y: number; width: number; height: number } }
    expect(result.needsYou).toBe('approve_crop')
    expect(result.ratio).toBe('4:3')

    const saved = call(s, 'approve_media_crop', { media_id: media.id, ratio: result.ratio, rect: result.rect, reason: REASON })
    expect(saved.cropId).toMatch(/^crp_/)
    expect(s.ctx.db.select().from(mediaCrops).all()).toHaveLength(1)
    const change = s.ctx.db.select().from(changes).all().filter((item) => item.kind === 'snapshot' && (item.snapshot as { op?: string }).op === 'approve_media_crop').at(-1)!
    await call(s, 'undo_change', { change_id: change.id, reason: 'The owner asked to drop the crop.' })
    expect(s.ctx.db.select().from(mediaCrops).all()).toHaveLength(0)
  })
})

describe('agentSections', () => {
  it('uses the singular when a column holds one section', () => {
    const [section] = agentSections([columns('b_cols01', [{ blocks: [quote('b_only01')] }, { blocks: [] }])])
    expect(section?.preview).toBe('1:1, 1 section')
  })
})
