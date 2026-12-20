import { describe, expect, it } from 'vitest'
import { parseManifest } from '../../shared/plugins/manifest'
import { fixtureCoreRange } from '../plugin-core-range'

const files = new Map<string, Buffer>([['note.html', Buffer.from('<section>Hello</section>')]])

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
  it('refuses a plugin that tries to replace the header', () => {
    const issues = issuesOf(manifest({ slot: 'header' }))
    expect(issues.some((issue) => issue.path === 'slot' && issue.message.includes('section'))).toBe(true)
    expect(JSON.stringify(issues).includes('header')).toBe(false)
    expect(issuesOf(manifest({ slot: 'footer' })).some((issue) => issue.message.includes('section'))).toBe(true)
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
})
