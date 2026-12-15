import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { designGuide, designLayoutCatalogue, DESIGN_GUIDE_MAX_CHARS } from '../server/services/agent/mcp-docs'
import { STARTER_TEMPLATES } from '../server/services/seed-data'
import { listBlockAiSummaries } from '../shared/ai/block-guide'
import { CORE_BLOCKS, STARTER_BLOCKS } from '../shared/blocks/library'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { withLibraryBlockUpdates, type TemplateRules } from '../shared/templates'
import { pageOutline, ratiosKeepingCount, typesForColumn } from '../app/utils/columns-outline'
import type { StoredBlock } from '../shared/blocks/registry'

const rules = (label: string, allowedBlocks: string[]): TemplateRules => ({ schemaVersion: 1, label, allowedBlocks, requiredBlocks: [], startingBlocks: [] })

describe('Columns is on', () => {
  it('registers Columns as core and keeps it off the all-blocks golden', () => {
    expect(readFileSync('shared/blocks/columns.ts', 'utf8')).not.toMatch(/blocks\/library/)
    const columns = createDefaultRegistry().get('Columns')
    expect(columns?.tier).toBe('core')
    expect(columns?.group).toBe('Layout')
    expect(CORE_BLOCKS.map((block) => block.type)).toContain('Columns')
    expect(STARTER_BLOCKS.map((block) => block.type)).not.toContain('Columns')
    expect(listBlockAiSummaries().find((row) => row.type === 'Columns')?.fields).toMatch(/parent_id/)
  })

  it('widens a full library on read, and not Story or a type with its own list', () => {
    const stored = STARTER_TEMPLATES.standard!.allowedBlocks.slice()
    expect(stored).not.toContain('Columns')
    const broad = withLibraryBlockUpdates(rules('Standard', stored))
    expect(broad.allowedBlocks).toContain('Columns')
    expect(stored).not.toContain('Columns')
    const original = ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'Stats', 'CardGrid', 'CallToAction', 'FAQ', 'DonationEmbed', 'Embed']
    expect(withLibraryBlockUpdates(rules('Old', original)).allowedBlocks).toContain('Columns')
    const story = withLibraryBlockUpdates(rules('Story', [...STARTER_TEMPLATES.story!.allowedBlocks]))
    expect(story.allowedBlocks).not.toContain('Columns')
    const own = withLibraryBlockUpdates(rules('Note', ['RichText', 'Quote']))
    expect(own.allowedBlocks).toEqual(['RichText', 'Quote'])
  })

  it('shows Columns ratio and gap, and CardGrid columns, under the design guide cap', () => {
    const guide = designGuide()
    const catalogue = designLayoutCatalogue()
    expect(DESIGN_GUIDE_MAX_CHARS).toBe(8_000)
    expect(guide.length).toBeLessThanOrEqual(DESIGN_GUIDE_MAX_CHARS)
    expect(guide).toContain(catalogue)
    const columns = catalogue.split('\n').find((line) => line.startsWith('| Columns |'))
    expect(columns).toContain('ratio: 1:1 (default), 2:1, 1:2, 1:1:1, 1:2:1, 1:1:1:1')
    expect(columns).toContain('gap: small (default), medium, large')
    const cards = catalogue.split('\n').find((line) => line.startsWith('| CardGrid |'))
    expect(cards).toContain('columns: 2, 3, 4')
  })
})

function block(id: string, type: string, props: Record<string, unknown> = {}): StoredBlock {
  return { id, type, v: 1, props }
}

describe('column outline', () => {
  it('nests columns left to right, then the blocks, and filters the add list', () => {
    const doc = [
      block('b_hero', 'Hero'),
      block('b_cols', 'Columns', {
        ratio: '1:2',
        columns: [
          { blocks: [block('b_left', 'Quote', { text: 'Left' })] },
          { blocks: [block('b_righta', 'RichText'), block('b_rightb', 'Image')] },
        ],
      }),
    ]
    const outline = pageOutline(doc)
    expect(outline.map((entry) => entry.type)).toEqual(['Hero', 'Columns'])
    expect(outline[1]!.columns?.map((column) => column.blocks.map((child) => child.id))).toEqual([['b_left'], ['b_righta', 'b_rightb']])
    expect(outline[1]!.columns?.[1]?.blocks[0]).toMatchObject({ parentId: 'b_cols', column: 1, index: 0 })
    const allowed = ['Hero', 'VideoHero', 'Columns', 'RichText', 'Quote', 'Image']
    expect(typesForColumn(allowed)).toEqual(['RichText', 'Quote', 'Image'])
    expect(ratiosKeepingCount({ ratio: '1:2', columns: [{}, {}] })).toEqual(['1:1', '2:1', '1:2'])
    expect(ratiosKeepingCount({ ratio: '1:1:1', columns: [{}, {}, {}] })).toEqual(['1:1:1', '1:2:1'])
  })
})
