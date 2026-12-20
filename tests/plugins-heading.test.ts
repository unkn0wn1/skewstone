// Add-panel headings: a plugin may declare its own heading (core 0.1.1+); category stays one of the six.
import { describe, expect, it } from 'vitest'
import { pluginCatalog } from '../server/services/plugins/catalog'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { blockDefinitions, parseManifest } from '../shared/plugins/manifest'
import { CORE_GROUPS, blockCatalog, groupCatalog, setPluginCatalog } from '../app/utils/block-fields'
import { fixtureCoreRange, headingCoreRange } from './plugin-core-range'

const files = new Map([['note.html', Buffer.from('<p>{{heading}}</p>')]])
function raw(block: Record<string, unknown> = {}, sitebuilder = headingCoreRange) {
  return {
    id: 'hello-note', name: 'Hello note', version: '1.0.0', sitebuilder, permissions: ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    blocks: [{ type: 'Note', v: 1, label: 'Note', category: 'Text', props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } }, template: 'note.html', example: { heading: 'Hi' }, ...block }],
  }
}

describe('plugin Add-panel heading', () => {
  it('accepts a heading with a 0.1.1+ range and carries it to the catalog', () => {
    const parsed = parseManifest(raw({ heading: 'Fundraising' }), files)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.manifest.blocks[0]!.heading).toBe('Fundraising')
    const [block] = pluginCatalog(createDefaultRegistry(blockDefinitions(parsed.value.manifest, 'self')))
    expect(block).toMatchObject({ category: 'Text', group: 'Fundraising' })
  })

  it('refuses a heading when the range still allows core 0.1.0, and a bad heading', () => {
    const old = parseManifest(raw({ heading: 'Fundraising' }, fixtureCoreRange), files)
    expect(old.ok).toBe(false)
    if (!old.ok) expect(old.issues.map((i) => i.path)).toContain('sitebuilder')
    const bad = parseManifest(raw({ heading: '<b>x</b>' }), files)
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.issues.map((i) => i.path)).toContain('blocks.0.heading')
  })

  it('a package without heading is unchanged, and old ranges still parse', () => {
    expect(parseManifest(raw({}, fixtureCoreRange), files).ok).toBe(true)
  })

  it('groups the built-in headings in order, then other headings A to Z', () => {
    const groups = groupCatalog([
      { type: 'a/Z', category: 'Text', group: 'Zoo' },
      { type: 'Embed', category: 'Embeds' },
      { type: 'RichText', category: 'Text' },
      { type: 'b/Y', category: 'Text', group: 'Appeals' },
      { type: 'Hero', category: 'Headers' },
      { type: 'c/T', category: 'Text' },
    ])
    expect(groups.map(([g]) => g)).toEqual(['Headers', 'Text', 'Embeds', 'Appeals', 'Zoo'])
    expect(groups[1]![1].map((i) => i.type)).toEqual(['RichText', 'c/T'])
  })

  it('puts People and proof after the six headings, and leaves Numbers and Timeline in Lists', () => {
    setPluginCatalog([{
      type: 'hello-note/Note',
      label: 'Note',
      category: 'Text',
      group: 'Appeals',
      trust: 'Self-installed',
      version: 1,
      sample: {},
      imageSlots: {},
      fields: [],
    }])
    try {
      const grouped = groupCatalog(blockCatalog())
      const names = grouped.map(([name]) => name)
      expect(names.slice(0, CORE_GROUPS.length)).toEqual([...CORE_GROUPS])
      expect(names.slice(CORE_GROUPS.length)).toEqual(['Appeals', 'Layout', 'People and proof'])
      const byType = Object.fromEntries(blockCatalog().map((item) => [item.type, item]))
      expect(grouped.find(([name]) => name === 'Layout')![1].map((item) => item.type)).toEqual(['Columns'])
      expect(grouped.find(([name]) => name === 'People and proof')![1].map((item) => item.type)).toEqual(['Quote', 'LogoCloud', 'Team', 'Testimonials'])
      expect(byType.Quote).toMatchObject({ category: 'Text', group: 'People and proof' })
      expect(byType.LogoCloud).toMatchObject({ category: 'Media', group: 'People and proof' })
      expect(byType.Testimonials).toMatchObject({ category: 'Text', group: 'People and proof' })
      expect(byType.Team).toMatchObject({ category: 'Lists', group: 'People and proof' })
      expect(byType.Stats).toMatchObject({ category: 'Lists', label: 'Numbers' })
      expect(byType.Stats?.group).toBeUndefined()
      expect(byType.Timeline).toMatchObject({ category: 'Lists' })
      expect(byType.Timeline?.group).toBeUndefined()
      expect(byType.Hero?.group).toBeUndefined()
      const lists = grouped.find(([name]) => name === 'Lists')![1].map((item) => item.type)
      expect(lists).toEqual(expect.arrayContaining(['Stats', 'Timeline', 'CardGrid', 'Pricing']))
      expect(lists).not.toContain('Team')
      const text = grouped.find(([name]) => name === 'Text')![1].map((item) => item.type)
      expect(text).not.toContain('Quote')
      expect(text).not.toContain('Testimonials')
      expect(grouped.find(([name]) => name === 'Media')![1].map((item) => item.type)).not.toContain('LogoCloud')
      expect(byType['hello-note/Note']).toMatchObject({ category: 'Text', group: 'Appeals', plugin: true })
      expect(byType.Pricing).toMatchObject({ category: 'Lists', label: 'Pricing' })
      expect(byType.Pricing?.group).toBeUndefined()
    } finally {
      setPluginCatalog([])
    }
  })
})
