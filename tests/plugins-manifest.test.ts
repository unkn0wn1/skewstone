import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseManifest, SETTINGS_MEDIA_MIN_CORE } from '../shared/plugins/manifest'
import { compileObjectSchema } from '../shared/plugins/schema-subset'
import { CORE_VERSION, compareSemver, coreRangeFor, nextCoreMinor, parseSemver, satisfiesCore } from '../shared/plugins/semver'
import { fixtureCoreRange } from './plugin-core-range'

const files = new Map<string, Buffer>([['note.html', Buffer.from('<section>Hello</section>')]])

function block(over: Record<string, unknown> = {}) {
  return {
    type: 'Note',
    v: 1,
    label: 'Note',
    category: 'Text',
    props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
    template: 'note.html',
    example: { heading: 'Hello' },
    ...over,
  }
}

function manifest(over: Record<string, unknown> = {}) {
  return {
    id: 'hello-note',
    name: 'Hello note',
    version: '1.0.0',
    sitebuilder: fixtureCoreRange,
    permissions: ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    blocks: [block()],
    ...over,
  }
}

function issuesOf(raw: unknown) {
  const parsed = parseManifest(raw, files)
  if (parsed.ok) return []
  return parsed.issues
}

describe('plugin manifests', () => {
  it('accepts a settings head link and still checks a literal address', () => {
    const parsed = parseManifest(manifest({
      permissions: ['blocks', 'head', 'settings'],
      csp: { img: ['https://images.example'], frame: [], script: [], connect: [], font: [] },
      settings: { type: 'object', fields: { cdn: { type: 'string', max: 200 } } },
      head: [
        { tag: 'link', rel: 'preconnect', href: '{{settings.cdn}}' },
        { tag: 'link', rel: 'preconnect', href: 'https://images.example/lib' },
      ],
    }), files)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.manifest.head).toEqual([
      { tag: 'link', rel: 'preconnect', href: '{{settings.cdn}}' },
      { tag: 'link', rel: 'preconnect', href: 'https://images.example/lib' },
    ])
    expect(parsed.value.origins).toContainEqual({ directive: 'head', origin: '{{settings.cdn}}' })

    const off = issuesOf(manifest({
      permissions: ['blocks', 'head'],
      head: [{ tag: 'link', rel: 'preconnect', href: 'https://not-listed.example' }],
    }))
    expect(off).toContainEqual({ path: 'head.0.href', message: 'List this address in the plugin allowed origins, or use a site path.' })
    expect(JSON.stringify(off).includes('not-listed.example')).toBe(false)
  })

  it('accepts a small declarative package', () => {
    const parsed = parseManifest(manifest(), files)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.manifest.id).toBe('hello-note')
    expect(parsed.value.manifest.blocks[0]?.agent).toEqual({ writable: false, describe: '' })
    expect(parsed.value.origins).toEqual([])
  })

  it('rejects an extra key, a bad id and an http origin', () => {
    expect(issuesOf({ ...manifest(), marketplace: true })).toContainEqual({ path: 'marketplace', message: 'This field is not allowed.' })

    const badId = issuesOf(manifest({ id: 'NOT-OK' }))
    expect(badId).toContainEqual({ path: 'id', message: 'Use a short name: a letter, then lowercase letters, numbers or hyphens.' })
    expect(JSON.stringify(badId).includes('NOT-OK')).toBe(false)

    const http = issuesOf(manifest({ csp: { img: ['http://images.example'], frame: [], script: [], connect: [], font: [] } }))
    expect(http).toContainEqual({ path: 'csp.img.0', message: 'Use an https address with a host and no path.' })
    expect(JSON.stringify(http).includes('images.example')).toBe(false)
  })

  it('refuses a csp origin that is not already the canonical form', () => {
    const issues = issuesOf(manifest({
      csp: {
        img: ['https://CDN.Example.com'],
        frame: ['https://cdn.example.com/'],
        script: ['https://cdn.example.com:443'],
        connect: [],
        font: [],
      },
    }))
    const message = 'Write this origin as https://cdn.example.com.'
    expect(issues).toContainEqual({ path: 'csp.img.0', message })
    expect(issues).toContainEqual({ path: 'csp.frame.0', message })
    expect(issues).toContainEqual({ path: 'csp.script.0', message })
    expect(JSON.stringify(issues).includes('CDN.Example')).toBe(false)
  })

  it('accepts a script origin and a listed script file', () => {
    const withJs = new Map(files)
    withJs.set('assets/widget.js', Buffer.from('var end = "</script>"\n'))
    const parsed = parseManifest(manifest({
      scripts: ['assets/widget.js'],
      csp: { img: [], frame: [], script: ['https://cdn.example'], connect: [], font: [] },
    }), withJs)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.manifest.scripts).toEqual(['assets/widget.js'])
    expect(parsed.value.origins).toEqual([{ directive: 'script', origin: 'https://cdn.example' }])

    const originOnly = parseManifest(manifest({ csp: { img: [], frame: [], script: ['https://cdn.example'], connect: [], font: [] } }), files)
    expect(originOnly.ok).toBe(true)
    if (!originOnly.ok) return
    expect(originOnly.value.manifest.scripts).toEqual([])

    const missing = issuesOf(manifest({ scripts: ['assets/widget.js'] }))
    expect(missing).toContainEqual({ path: 'scripts.0', message: 'This file is not in the archive.' })

    const extra = new Map(withJs)
    extra.set('other.js', Buffer.from('nope'))
    const undeclared = parseManifest(manifest({ scripts: ['assets/widget.js'] }), extra)
    expect(undeclared.ok).toBe(false)
    if (undeclared.ok) return
    expect(undeclared.issues).toContainEqual({ path: 'other.js', message: 'A script file must be listed in scripts.' })

    const breakout = issuesOf(manifest({ scripts: ['../widget.js'] }))
    expect(breakout).toContainEqual({ path: 'scripts.0', message: 'Use a path like assets/widget.js, with no spaces or symbols.' })
    const spaced = issuesOf(manifest({ scripts: ['assets/my widget.js'] }))
    expect(spaced).toContainEqual({ path: 'scripts.0', message: 'Use a path like assets/widget.js, with no spaces or symbols.' })

    const badOrigin = issuesOf(manifest({ csp: { img: [], frame: [], script: ['https://cdn.example/lib.js'], connect: [], font: [] } }))
    expect(badOrigin).toContainEqual({ path: 'csp.script.0', message: 'Use an https address with a host and no path.' })
  })

  it('rejects a core range that excludes this version, banned schema and a migration gap', () => {
    const range = issuesOf(manifest({ sitebuilder: '>=0.5.0 <0.6.0' }))
    expect(range).toContainEqual({ path: 'sitebuilder', message: 'This plugin does not support this version of sitebuilder.' })
    expect(JSON.stringify(range).includes('0.5.0')).toBe(false)

    const refProps = { type: 'object', fields: { heading: { $ref: '#/defs/heading' } } }
    const refIssues = issuesOf(manifest({ blocks: [block({ props: refProps })] }))
    expect(refIssues.some((issue) => issue.message === 'This schema feature is not allowed.')).toBe(true)
    expect(JSON.stringify(refIssues).includes('#/defs')).toBe(false)

    const patternProps = { type: 'object', fields: { heading: { type: 'string', max: 80, pattern: 'secret-pattern', required: true } } }
    const patternIssues = issuesOf(manifest({ blocks: [block({ props: patternProps, example: { heading: 'Hello' } })] }))
    expect(patternIssues.some((issue) => issue.message === 'This schema feature is not allowed.')).toBe(true)
    expect(JSON.stringify(patternIssues).includes('secret-pattern')).toBe(false)

    const gap = issuesOf(manifest({
      blocks: [block({ v: 3 })],
      migrations: { Note: { '1->2': 'rename:title->heading' } },
    }))
    expect(gap.some((issue) => issue.message === 'The migrations skip a version.')).toBe(true)
  })

  it('rejects a long agent description and an unknown agentNever name', () => {
    const described = issuesOf(manifest({ blocks: [block({ agent: { describe: 'a'.repeat(201) } })] }))
    expect(described).toContainEqual({ path: 'blocks.0.agent.describe', message: 'Keep this under 200 characters.' })
    const never = issuesOf(manifest({ blocks: [block({ agentNever: ['missingProp'] })] }))
    expect(never).toContainEqual({ path: 'blocks.0.agentNever.0', message: 'This name is not a prop on the block.' })
  })

  it('parses this core version and plain semver', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
    expect(CORE_VERSION).toBe(pkg.version)
    expect(parseSemver('0.1.0')).toEqual({ major: 0, minor: 1, patch: 0 })
    expect(parseSemver('01.0.0')).toBeNull()
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1)
    expect(compareSemver('1.2.0', 'nope')).toBeNull()
    expect(satisfiesCore(fixtureCoreRange)).toBe(true)
    expect(satisfiesCore(`>=${nextCoreMinor()}`)).toBe(false)
    expect(nextCoreMinor('0.3.1')).toBe('0.4.0')
    expect(coreRangeFor('0.1.0', '0.3.1')).toBe('>=0.1.0 <0.4.0')
    expect(coreRangeFor('0.4.0', '0.3.1')).toBe('>=0.4.0 <0.5.0')
    expect(coreRangeFor('0.1.0', '0.4.0')).toBe('>=0.1.0 <0.5.0')
  })

  it('accepts image, link and list settings above 20 fields, and refuses them on a reply', () => {
    const range = coreRangeFor(SETTINGS_MEDIA_MIN_CORE)
    const strings = Object.fromEntries(Array.from({ length: 18 }, (_, index) => [`n${index}`, { type: 'string', max: 8 }]))
    const settings = {
      type: 'object',
      fields: {
        logo: { type: 'image' },
        more: { type: 'link' },
        badges: {
          type: 'list',
          max: 12,
          item: {
            type: 'object',
            fields: {
              logo: { type: 'image' },
              name: { type: 'string', max: 80 },
              more: { type: 'link' },
            },
          },
        },
        ...strings,
      },
    }
    const parsed = parseManifest(manifest({
      sitebuilder: range,
      permissions: ['blocks', 'settings'],
      settings,
      blocks: [block({ imageSlots: { logo: { width: 320, height: 80 }, 'badges.logo': { width: 160, height: 80 } } })],
    }), files)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.manifest.blocks[0]?.imageSlots).toEqual({
      logo: { width: 320, height: 80 },
      'badges.logo': { width: 160, height: 80 },
    })

    const old = issuesOf(manifest({
      permissions: ['blocks', 'settings'],
      settings: { type: 'object', fields: { logo: { type: 'image' } } },
    }))
    expect(old.some((issue) => issue.path === 'sitebuilder' && issue.message.includes(SETTINGS_MEDIA_MIN_CORE))).toBe(true)

    const tooMany = issuesOf(manifest({
      sitebuilder: range,
      permissions: ['blocks', 'settings'],
      settings: { type: 'object', fields: Object.fromEntries(Array.from({ length: 41 }, (_, index) => [`n${index}`, { type: 'string', max: 8 }])) },
    }))
    expect(tooMany).toContainEqual(expect.objectContaining({ message: 'There are too many fields.' }))

    const reply = compileObjectSchema(
      { type: 'object', fields: { logo: { type: 'image' } } },
      { path: 'response', mode: 'settings', allowEndpoint: false },
    )
    expect(reply.schema).toBeNull()
    expect(reply.issues).toContainEqual({ path: 'response.fields.logo', message: 'Settings only allow text, numbers, yes or no, and choices.' })

    const group = compileObjectSchema(
      { type: 'object', fields: { card: { type: 'object', fields: { name: { type: 'string', max: 10 } } } } },
      { path: 'settings', mode: 'settings' },
    )
    expect(group.issues[0]?.message).toBe('Settings only allow text, numbers, yes or no, choices, an image, a link, or a list.')
  })
})
