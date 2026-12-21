import { describe, expect, it } from 'vitest'
import { parseManifest } from '../../shared/plugins/manifest'
import { coreRangeFor } from '../../shared/plugins/semver'
import { fixtureCoreRange } from '../plugin-core-range'

const chromeRange = coreRangeFor('0.4.0')

const files = new Map<string, Buffer>([
  ['note.html', Buffer.from('<section>Hello</section>')],
  ['chrome.html', Buffer.from('<header><a href="/">Home</a></header>')],
])

function manifest(over: Record<string, unknown> = {}) {
  return {
    id: 'hello-note',
    name: 'Hello note',
    version: '1.0.0',
    sitebuilder: fixtureCoreRange,
    permissions: ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    blocks: [{
      type: 'Note',
      v: 1,
      label: 'Note',
      category: 'Text',
      props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
      template: 'note.html',
      example: { heading: 'Hello' },
    }],
    ...over,
  }
}

function issuesOf(raw: unknown) {
  const parsed = parseManifest(raw, files)
  if (parsed.ok) return []
  return parsed.issues
}

describe('plugin slot', () => {
  it('rejects an unknown slot without repeating the value', () => {
    const issues = issuesOf(manifest({ slot: 'sidebar' }))
    expect(issues.some((issue) => issue.path === 'slot')).toBe(true)
    expect(JSON.stringify(issues).includes('sidebar')).toBe(false)
  })

  it('rejects a section plugin that claims the header or the footer', () => {
    expect(issuesOf(manifest({ slot: 'header' })).length).toBeGreaterThan(0)
    expect(issuesOf(manifest({ slot: 'footer' })).length).toBeGreaterThan(0)
  })

  it('accepts a missing slot and slot section', () => {
    const omitted = parseManifest(manifest(), files)
    expect(omitted.ok).toBe(true)
    if (!omitted.ok) return
    expect(omitted.value.manifest.slot).toBe('section')

    const section = parseManifest(manifest({ slot: 'section' }), files)
    expect(section.ok).toBe(true)
    if (!section.ok) return
    expect(section.value.manifest.slot).toBe('section')
  })

  it('accepts a header or footer when it declares chrome and not blocks', () => {
    for (const slot of ['header', 'footer'] as const) {
      const parsed = parseManifest({
        id: 'harbour-bar',
        name: 'Harbour bar',
        version: '1.0.0',
        sitebuilder: chromeRange,
        permissions: ['chrome'],
        csp: { img: [], frame: [], script: [], connect: [], font: [] },
        slot,
        chrome: { template: 'chrome.html', ...(slot === 'header' ? { overHero: true } : {}) },
      }, files)
      expect(parsed.ok).toBe(true)
      if (!parsed.ok) return
      expect(parsed.value.manifest.slot).toBe(slot)
      expect(parsed.value.manifest.blocks).toEqual([])
      expect(parsed.value.manifest.chrome?.template).toBe('chrome.html')
    }
  })
})
