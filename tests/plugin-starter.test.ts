// Plugin starter: the CLI and the agent tools share one scaffold and one static check; neither signs.
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { scaffoldPlugin, scaffoldProblems, starterCoreRange } from '../shared/plugins/scaffold'
import { checkPluginFiles } from '../shared/plugins/check'
import { preparePluginArchive } from '../server/services/plugins/install'
import { packFiles } from '../server/services/plugins/pack-files'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'
import { main } from '../packages/create-skewstone-plugin/src/cli'
import { rowIndexFiles } from './fixtures/row-index-plugin'
import { endpointCoreRange } from './plugin-core-range'

const op = (name: string) => ADMIN_OPERATIONS.find((o) => o.name === name)!
const agent = (role: string) => ({ actor: { role, isOperator: false } }) as never
const packable = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).filter(([p]) => p !== 'README.md'))

describe('scaffoldPlugin', () => {
  it.each([
    ['acme-note', 'An acme note'],
    ['simple-note', 'A simple note'],
  ])('uses the indefinite article for %s in the default description', (id, prefix) => {
    const files = scaffoldPlugin({ id })
    const manifest = JSON.parse(files['plugin.json']!)
    expect(manifest.blocks[0].agent.describe).toBe(`${prefix} section with a heading and a short text.`)
  })

  it('makes a package that passes the static check and the install test render', async () => {
    const files = scaffoldPlugin({ id: 'acme-note', block: 'Note', category: 'Text', heading: 'Fundraising' })
    expect(Object.keys(files).sort()).toEqual(['README.md', 'note.css', 'note.html', 'plugin.json'])
    expect(checkPluginFiles(files).ok).toBe(true)
    const prepared = await preparePluginArchive(packFiles(packable(files)), null)
    expect(prepared.verdict.trust).toBe('self')
    expect(prepared.manifest.blocks[0]).toMatchObject({ type: 'Note', heading: 'Fundraising', category: 'Text' })
  })

  it('refuses bad input and pins a range for this core minor', () => {
    expect(scaffoldProblems({ id: 'Bad Id' }).length).toBeGreaterThan(0)
    expect(scaffoldProblems({ id: 'ok-id', category: 'Nope' as never }).length).toBeGreaterThan(0)
    expect(starterCoreRange('0.1.1')).toBe('>=0.1.1 <0.2.0')
  })

  it('reports CSS and template problems with their file', () => {
    const files = scaffoldPlugin({ id: 'acme-note' })
    const bad = checkPluginFiles({ ...files, 'note.css': '.x{background:url(http://evil.test/a.png)}', 'note.html': '<p>{{nope}}</p>' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.issues.map((i) => i.path).join(' ')).toMatch(/note\.(css|html)/)
  })
})

describe('create-skewstone-plugin CLI', () => {
  it('scaffolds into an empty folder, checks and packs; refuses a non-empty folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'sbp-'))
    const dir = join(root, 'acme-note')
    const out: string[] = []
    const log = (s: string) => out.push(s)
    expect(main([dir, '--block', 'Note'], log, log)).toBe(0)
    expect(JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')).id).toBe('acme-note')
    expect(existsSync(join(dir, 'README.md'))).toBe(true)
    const tgz = join(root, 'acme-note.tgz')
    expect(main(['check', dir, '--pack', tgz], log, log)).toBe(0)
    expect(readFileSync(tgz).subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]))
    expect(main([dir], log, log)).not.toBe(0)
    writeFileSync(join(dir, 'note.css'), '.x{background:url(http://evil.test/a.png)}')
    expect(main(['check', dir], log, log)).toBe(1)
    mkdirSync(join(root, 'empty'))
    expect(main(['check', join(root, 'empty')], log, log)).not.toBe(0)
  })
})

describe('scaffold_plugin / validate_plugin agent tools', () => {
  it('returns files, validates them with the full test render, and never installs', async () => {
    const { files } = await op('scaffold_plugin').run({} as never, agent('designer'), { plugin_id: 'acme-note' } as never) as { files: Record<string, string> }
    const ok = await op('validate_plugin').run({} as never, agent('designer'), { files } as never) as Record<string, unknown>
    expect(ok).toMatchObject({ ok: true, pluginId: 'acme-note', blocks: ['acme-note/Note'], trust: 'self' })
    const bad = await op('validate_plugin').run({} as never, agent('designer'), { files: { ...files, 'note.html': '<p>{{nope}}</p>' } } as never) as Record<string, unknown>
    expect(bad.ok).toBe(false)
    expect(op('validate_plugin').level).toBe('read')
    expect(op('validate_plugin').method).toBe('POST')
    const row = await op('validate_plugin').run({} as never, agent('designer'), { files: rowIndexFiles() } as never) as Record<string, unknown>
    expect(row).toMatchObject({ ok: true, pluginId: 'row-index', blocks: ['row-index/Index'], trust: 'self' })
  })

  it('needs plugin install rights', () => {
    expect(() => op('scaffold_plugin').run({} as never, agent('viewer'), { plugin_id: 'acme-note' } as never)).toThrow(/may not/)
  })
})

describe('backend contract check', () => {
  function contractFiles(example: unknown) {
    const manifest = {
      id: 'live-total', name: 'Live total', version: '1.0.0', sitebuilder: endpointCoreRange, permissions: ['blocks', 'settings'],
      csp: { img: [], frame: [], script: [], connect: [], font: [] },
      endpoints: [{ name: 'total', method: 'GET', params: [], response: { type: 'object', fields: { raised: { type: 'number', required: true } } }, example }],
      settings: { type: 'object', fields: { totalUrl: { type: 'endpoint', endpoint: 'total' } } },
      blocks: [{ type: 'Total', v: 1, label: 'Total', category: 'Text', props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } }, template: 'total.html', example: { heading: 'Raised' } }],
    }
    return { 'plugin.json': JSON.stringify(manifest), 'total.html': '<section class="total">{{heading}}</section>' }
  }

  it('accepts a good contract and rejects a bad example, and the package is 0.1.2', () => {
    expect(JSON.parse(readFileSync(new URL('../packages/create-skewstone-plugin/package.json', import.meta.url), 'utf8')).version).toBe('0.1.2')
    expect(checkPluginFiles(contractFiles({ raised: 1 })).ok).toBe(true)
    const bad = checkPluginFiles(contractFiles({ raised: 'nope' }))
    expect(bad.ok).toBe(false)
    const root = mkdtempSync(join(tmpdir(), 'sbp-'))
    const dir = join(root, 'live-total')
    mkdirSync(dir)
    const files = contractFiles({ raised: 'nope' })
    writeFileSync(join(dir, 'plugin.json'), files['plugin.json'])
    writeFileSync(join(dir, 'total.html'), files['total.html'])
    expect(main(['check', dir], () => undefined, () => undefined)).toBe(1)
  })
})
