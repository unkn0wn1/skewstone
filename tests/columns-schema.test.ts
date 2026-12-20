import { describe, expect, it } from 'vitest'
import { columnsBlock, COLUMN_RATIOS, type ColumnRatio } from '../shared/blocks/columns'
import { eachBlock } from '../shared/blocks/walk'
import { createDefaultRegistry, type StoredBlock } from '../shared/blocks/registry'
import { Hero, VideoHero } from '../shared/blocks/library'
import { sampleContentHash } from '../shared/kits/sample-content'
import { emptyPageDoc, validatePageDoc } from '../shared/page'
import { blockDefinitions, type PluginManifest } from '../shared/plugins/manifest'
import type { TemplateRules } from '../shared/templates'
import { fixtureCoreRange } from './plugin-core-range'

const registry = createDefaultRegistry()

function bid(n: number): string {
  return `b_${n.toString(36).padStart(4, '0')}`
}

function divider(id: string, props: Record<string, unknown> = { space: 'small' }): StoredBlock {
  return { id, type: 'Divider', v: 1, props }
}

function slots(count: number): { blocks: StoredBlock[] }[] {
  return Array.from({ length: count }, () => ({ blocks: [] }))
}

function columns(props: Record<string, unknown>, id = bid(1)): StoredBlock {
  return { id, type: 'Columns', v: 1, props }
}

function page(blocks: StoredBlock[]) {
  const doc = emptyPageDoc('Columns')
  doc.blocks = blocks
  return doc
}

function checked(blocks: StoredBlock[], rules: TemplateRules | null = null, opts?: { enforceRequired: boolean }) {
  return validatePageDoc(page(blocks), registry, rules, opts)
}

function noteManifest(): PluginManifest {
  return {
    id: 'hello-note',
    name: 'Hello note',
    version: '1.0.0',
    sitebuilder: fixtureCoreRange,
    permissions: ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    scripts: [],
    head: [],
    slot: 'section',
    blocks: [{
      type: 'Note',
      v: 1,
      label: 'Note',
      category: 'Text',
      props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
      template: 'note.html',
      example: { heading: 'Hello' },
      computed: [],
      agent: { writable: false, describe: 'A short note' },
      agentNever: [],
      money: false,
    }],
  }
}

describe('Columns schema', () => {
  it('fills ratio, gap, align and stack, and normalises a child', () => {
    const sample = registry.validate({ id: bid(1), type: 'Columns', v: 1, props: columnsBlock.sample as Record<string, unknown> })
    expect(sample.ok).toBe(true)
    const result = checked([columns({
      background: 'warm',
      columns: [{ blocks: [divider(bid(2), {})] }, { align: 'bottom', blocks: [] }],
    })])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.doc.blocks[0]?.props).toEqual({
      ratio: '1:1',
      gap: 'small',
      stack: [0, 1],
      background: 'warm',
      columns: [
        { align: 'top', blocks: [{ id: bid(2), type: 'Divider', v: 1, props: { space: 'medium' } }] },
        { align: 'bottom', blocks: [] },
      ],
    })
    const badBackground = checked([columns({ background: 'neon', columns: slots(2) })])
    expect(badBackground.ok).toBe(false)
    if (!badBackground.ok) expect(badBackground.issues[0]?.path).toBe('blocks.0.props.background')
  })

  it('accepts each ratio with its column count and refuses a different count', () => {
    for (const [ratio, count] of Object.entries(COLUMN_RATIOS) as [ColumnRatio, number][]) {
      const ok = checked([columns({ ratio, columns: slots(count) })])
      expect(ok.ok, ratio).toBe(true)
      if (ok.ok) {
        expect(ok.doc.blocks[0]?.props.stack).toEqual(Array.from({ length: count }, (_, index) => index))
        expect(ok.doc.blocks[0]?.props.columns).toHaveLength(count)
      }
      const short = checked([columns({ ratio, columns: slots(count - 1) })])
      expect(short.ok, ratio).toBe(false)
      if (!short.ok) {
        expect(short.issues).toContainEqual({ path: 'blocks.0.props.columns', message: `A ${ratio} section needs ${count} columns.` })
      }
    }
  })

  it('refuses a stack that is not a permutation and keeps a reversed one', () => {
    const base = { columns: slots(2) }
    const dup = checked([columns({ ...base, stack: [0, 0] })])
    const range = checked([columns({ ...base, stack: [0, 2] })])
    const negative = checked([columns({ ...base, stack: [-1, 0] })])
    const short = checked([columns({ ...base, stack: [0] })])
    const long = checked([columns({ ...base, stack: [0, 1, 2] })])
    expect(dup.ok).toBe(false)
    expect(range.ok).toBe(false)
    expect(negative.ok).toBe(false)
    expect(short.ok).toBe(false)
    expect(long.ok).toBe(false)
    if (!dup.ok) expect(dup.issues).toEqual([{ path: 'blocks.0.props.stack', message: 'Column 0 is listed twice. List each column once.' }])
    if (!range.ok) expect(range.issues).toEqual([{ path: 'blocks.0.props.stack', message: 'There is no column 2. Use 0 to 1.' }])
    if (!negative.ok) expect(negative.issues).toEqual([{ path: 'blocks.0.props.stack', message: 'There is no column -1. Use 0 to 1.' }])
    if (!short.ok) expect(short.issues).toEqual([{ path: 'blocks.0.props.stack', message: 'List each of the 2 columns once.' }])
    if (!long.ok) expect(long.issues).toEqual([{ path: 'blocks.0.props.stack', message: 'List each of the 2 columns once.' }])

    const flipped = checked([columns({ gap: 'large', stack: [1, 0], columns: slots(2) })])
    expect(flipped.ok).toBe(true)
    if (flipped.ok) expect(flipped.doc.blocks[0]?.props).toMatchObject({ gap: 'large', stack: [1, 0] })
  })

  it('holds at most 12 sections in a column', () => {
    const twelve = Array.from({ length: 12 }, (_, index) => divider(bid(10 + index)))
    const distinct = [0, 1, 2, 3].map((column) => ({
      blocks: Array.from({ length: 12 }, (_, index) => divider(bid(10 + column * 12 + index))),
    }))
    const ok = checked([columns({ ratio: '1:1:1:1', columns: distinct })])
    expect(ok.ok).toBe(true)
    if (ok.ok) expect([...eachBlock(ok.doc.blocks)]).toHaveLength(49)

    const crowded = checked([columns({ columns: [{ blocks: [...twelve, divider(bid(30))] }, { blocks: [] }] })])
    expect(crowded.ok).toBe(false)
    if (!crowded.ok) {
      expect(crowded.issues).toEqual([{ path: 'blocks.0.props.columns.0.blocks', message: 'A column holds at most 12 sections.' }])
    }
  })

  it('refuses a nested Columns, a Hero and a VideoHero', () => {
    const heroes = checked([columns({
      columns: [
        { blocks: [{ id: bid(2), type: 'Hero', v: 1, props: { ...Hero.sample } }] },
        { blocks: [{ id: bid(3), type: 'VideoHero', v: 1, props: { ...VideoHero.sample } }] },
      ],
    })])
    expect(heroes.ok).toBe(false)
    if (!heroes.ok) {
      expect(heroes.issues).toEqual([
        { path: 'blocks.0.props.columns.0.blocks.0.type', message: 'Move the hero to the top of the page. It cannot sit in a column.' },
        { path: 'blocks.0.props.columns.1.blocks.0.type', message: 'Move the video hero to the top of the page. It cannot sit in a column.' },
      ])
    }

    const nested = checked([columns({ columns: [{ blocks: [columns({ columns: slots(2) }, bid(2))] }, { blocks: [] }] })])
    expect(nested.ok).toBe(false)
    if (!nested.ok) {
      expect(nested.issues).toEqual([
        { path: 'blocks.0.props.columns.0.blocks.0.type', message: 'Columns cannot sit inside another Columns section.' },
      ])
    }
  })

  it('allows a plugin block in a column and checks its props', () => {
    const withNote = createDefaultRegistry(blockDefinitions(noteManifest(), 'self'))
    const note = (heading: string): StoredBlock => ({ id: bid(2), type: 'hello-note/Note', v: 1, props: { heading } })
    const ok = validatePageDoc(page([columns({ columns: [{ blocks: [note('Hello')] }, { blocks: [] }] })]), withNote, null)
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      const columnsProps = ok.doc.blocks[0]?.props.columns as { blocks: StoredBlock[] }[]
      expect(columnsProps[0]?.blocks[0]).toMatchObject({ type: 'hello-note/Note', props: { heading: 'Hello' } })
    }
    const bad = validatePageDoc(page([columns({ columns: [{ blocks: [note('x'.repeat(81))] }, { blocks: [] }] })]), withNote, null)
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.issues).toContainEqual({ path: 'blocks.0.props.columns.0.blocks.0.props.heading', message: 'Keep this under 80 characters.' })
    }
  })

  it('refuses an id shared by a top-level section and a child', () => {
    const shared = bid(2)
    const result = checked([
      divider(shared),
      columns({ columns: [{ blocks: [divider(shared)] }, { blocks: [] }] }, bid(3)),
    ])
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issues).toEqual([{ path: 'blocks.1.props.columns.0.blocks.0.id', message: 'Two sections have the same id.' }])
    }
  })

  it('counts every section in the tree toward 100', () => {
    const fit = checked([
      ...Array.from({ length: 97 }, (_, index) => divider(bid(index))),
      columns({ columns: [{ blocks: [divider(bid(98)), divider(bid(99))] }, { blocks: [] }] }, bid(97)),
    ])
    expect(fit.ok).toBe(true)

    const over = checked([
      ...Array.from({ length: 98 }, (_, index) => divider(bid(index))),
      columns({ columns: [{ blocks: [divider(bid(99)), divider(bid(100))] }, { blocks: [] }] }, bid(98)),
    ])
    expect(over.ok).toBe(false)
    if (!over.ok) expect(over.issues).toEqual([{ path: 'blocks', message: 'A page can have at most 100 sections.' }])
  })

  it('reports a child prop error at the nested path', () => {
    const blocks = [
      divider(bid(1)),
      divider(bid(2)),
      columns({
        columns: [{
          blocks: [
            divider(bid(4)),
            { id: bid(5), type: 'CallToAction', v: 1, props: { heading: 'x'.repeat(81), button: { label: 'Donate', href: '#donate' } } },
          ],
        }, { blocks: [] }],
      }, bid(3)),
    ]
    expect([...eachBlock(blocks)].find((visit) => visit.block.id === bid(5))).toMatchObject({
      path: 'blocks.2.props.columns.0.blocks.1',
      parentId: bid(3),
      column: 0,
      index: 1,
    })
    const result = checked(blocks)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issues).toEqual([{ path: 'blocks.2.props.columns.0.blocks.1.props.heading', message: 'Keep this under 80 characters.' }])
    }
  })

  it('sanitises css on a child the same way as a top-level section', () => {
    const source = '& { background: #f6f1ea }'
    const kept = checked([columns({ columns: [{ blocks: [{ ...divider(bid(2)), css: source }] }, { blocks: [] }] })])
    expect(kept.ok).toBe(true)
    if (kept.ok) {
      const child = (kept.doc.blocks[0]?.props.columns as { blocks: StoredBlock[] }[])[0]?.blocks[0]
      expect(child?.css).toBe(source)
    }
    const blank = checked([columns({ columns: [{ blocks: [{ ...divider(bid(2)), css: '  \n' }] }, { blocks: [] }] })])
    expect(blank.ok).toBe(true)
    if (blank.ok) {
      const child = (blank.doc.blocks[0]?.props.columns as { blocks: StoredBlock[] }[])[0]?.blocks[0]
      expect(child).not.toHaveProperty('css')
    }
    const bad = checked([columns({ columns: [{ blocks: [{ ...divider(bid(2)), css: 'a { background: url(javascript:alert(1)) }' }] }, { blocks: [] }] })])
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.issues[0]?.path).toBe('blocks.0.props.columns.0.blocks.0.css')
      expect(bad.issues[0]?.message).toMatch(/^Line \d+, column \d+:/)
    }
  })

  it('applies page-type rules inside a column', () => {
    const story: TemplateRules = {
      schemaVersion: 1,
      label: 'Story',
      allowedBlocks: ['Columns', 'Divider', 'Quote'],
      requiredBlocks: ['Quote'],
      startingBlocks: [],
    }
    const quote = (id: string): StoredBlock => ({ id, type: 'Quote', v: 1, props: { text: 'They gave him a second chance.', attribution: 'A volunteer' } })
    const inside = checked([columns({ columns: [{ blocks: [quote(bid(2))] }, { blocks: [] }] })], story, { enforceRequired: true })
    expect(inside.ok).toBe(true)
    const top = checked([quote(bid(2))], story, { enforceRequired: true })
    expect(top.ok).toBe(true)
    const missing = checked([columns({ columns: [{ blocks: [divider(bid(2))] }, { blocks: [] }] })], story, { enforceRequired: true })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.issues).toEqual([{ path: 'blocks', message: 'A Story page needs a "Quote" section.' }])

    const foreign = checked([columns({
      columns: [{ blocks: [{ id: bid(2), type: 'CallToAction', v: 1, props: { heading: 'Help', button: { label: 'Donate', href: '#donate' } } }] }, { blocks: [] }],
    })], story)
    expect(foreign.ok).toBe(false)
    if (!foreign.ok) {
      expect(foreign.issues).toEqual([{ path: 'blocks.0.props.columns.0.blocks.0.type', message: 'A "CallToAction" section isn\'t allowed on a Story page.' }])
    }

    const banned = checked(
      [columns({ columns: [{ blocks: [divider(bid(2))] }, { blocks: [] }] })],
      { ...story, allowedBlocks: ['Divider', 'Quote'], requiredBlocks: [] },
    )
    expect(banned.ok).toBe(false)
    if (!banned.ok) expect(banned.issues).toEqual([{ path: 'blocks.0.type', message: 'A "Columns" section isn\'t allowed on a Story page.' }])
  })
})

describe('sampleContentHash', () => {
  it('treats child ids as the same and keeps stack', () => {
    const props = {
      ratio: '1:1',
      stack: [0, 1],
      columns: [{ blocks: [divider(bid(2))] }, { blocks: [divider(bid(3))] }],
    }
    const left = retag(props, 'a')
    const right = retag(props, 'b')
    expect(left).not.toEqual(right)
    const hash = (value: Record<string, unknown>) => sampleContentHash(registry, 'Columns', value)
    expect(hash(left)).toBe(hash(right))
    expect(hash({ ...right, stack: [1, 0] })).not.toBe(hash(left))
  })
})

function retag(props: Record<string, unknown>, mark: string): Record<string, unknown> {
  const root: StoredBlock = { id: bid(1), type: 'Columns', v: 1, props: structuredClone(props) }
  let seen = 0
  for (const visit of eachBlock([root])) {
    if (visit.column === undefined) continue
    visit.block.id = `b_${mark}${seen.toString(36).padStart(3, '0')}`
    seen += 1
  }
  expect(seen).toBe(2)
  return root.props
}
