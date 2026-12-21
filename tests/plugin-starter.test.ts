// Plugin starter: the CLI and the agent tools share one scaffold and one static check; neither signs.
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { scaffoldPlugin, scaffoldProblems, starterCoreRange } from '../shared/plugins/scaffold'
import { checkPluginFiles } from '../shared/plugins/check'
import { preparePluginArchive } from '../server/services/plugins/install'
import { testRenderPlugin } from '../server/services/plugins/render-check'
import { packFiles } from '../server/services/plugins/pack-files'
import { renderPageHtml } from '../server/services/render'
import { emptyPageDoc } from '../shared/page'
import { defaultSitePartDoc, type FooterDoc, type HeaderDoc, type MenuDoc } from '../shared/site-parts'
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

  it('treats an omitted type as a block and keeps the same four files', () => {
    const id = 'acme-note'
    expect(scaffoldPlugin({ id })).toEqual(scaffoldPlugin({ id, type: 'block' }))
    expect(Object.keys(scaffoldPlugin({ id })).sort()).toEqual(['README.md', 'note.css', 'note.html', 'plugin.json'])
  })

  it.each(['header', 'footer'] as const)('makes a %s package that passes the static check, the test render and the pack', async (type) => {
    const id = `acme-${type}`
    const files = scaffoldPlugin({ id, type })
    expect(Object.keys(files).sort()).toEqual(['README.md', 'chrome.css', 'chrome.html', 'plugin.json'])
    const checked = checkPluginFiles(files)
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.manifest.slot).toBe(type)
    expect(files['chrome.html']).toMatch(new RegExp(`^<${type} `))
    expect(files['chrome.html']).not.toContain('data-chrome-plugin')
    const packed = Object.entries(packable(files)).map(([path, text]) => ({ path, bytes: Buffer.from(text) }))
    const rendered = await testRenderPlugin({ manifest: checked.manifest, files: packed })
    expect(rendered.ok).toBe(true)
    const prepared = await preparePluginArchive(packFiles(packable(files)), null)
    expect(prepared.verdict.trust).toBe('self')
    expect(prepared.manifest.slot).toBe(type)
  })

  it('draws each menu label once and never an anchor without an address', async () => {
    const headerFiles = scaffoldPlugin({ id: 'hh', type: 'header' })
    const footerFiles = scaffoldPlugin({ id: 'ff', type: 'footer' })
    const headerChecked = checkPluginFiles(headerFiles)
    const footerChecked = checkPluginFiles(footerFiles)
    expect(headerChecked.ok).toBe(true)
    expect(footerChecked.ok).toBe(true)
    if (!headerChecked.ok || !footerChecked.ok) return
    const toFiles = (files: Record<string, string>) => Object.entries(packable(files)).map(([path, text]) => ({ path, bytes: Buffer.from(text) }))
    const headerBuilt = await testRenderPlugin({ manifest: headerChecked.manifest, files: toFiles(headerFiles) })
    const footerBuilt = await testRenderPlugin({ manifest: footerChecked.manifest, files: toFiles(footerFiles) })
    expect(headerBuilt.ok && headerBuilt.chrome).toBeTruthy()
    expect(footerBuilt.ok && footerBuilt.chrome).toBeTruthy()
    if (!headerBuilt.ok || !headerBuilt.chrome || !footerBuilt.ok || !footerBuilt.chrome) return
    const menu = (items: MenuDoc['items']): MenuDoc => ({ schemaVersion: 1, items })
    const link = (url: string) => ({ type: 'url' as const, url })
    const header = { ...(defaultSitePartDoc('header') as HeaderDoc), pluginId: 'hh', menuKey: 'main', utilityMenuKey: 'util' }
    const footer = {
      ...(defaultSitePartDoc('footer') as FooterDoc),
      pluginId: 'ff',
      linksMenuKey: 'links',
      legalMenuKey: 'legal',
      extraMenus: [{ key: 'more', title: 'More' }],
    }
    const rendered = await renderPageHtml({
      doc: emptyPageDoc('Plugin check'),
      pageId: 'pg_plugincheck',
      versionId: 'ver_plugincheck',
      path: '/',
      site: {
        name: 'Plugin check',
        origin: 'https://example.org',
        titlePattern: '{page}',
        allowIndexing: false,
        defaultSocialImage: null,
        tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
        header: { id: 'sp_header', doc: header },
        footer: { id: 'sp_footer', doc: footer },
        banner: null,
        menus: {
          main: { id: 'sp_main', doc: menu([
            { id: 'b_high0001', label: 'Highlighted', target: link('/'), highlight: true, children: [] },
            { id: 'b_about001', label: 'About', target: link('/about'), children: [{ id: 'b_team0001', label: 'Team', target: link('/about/team') }] },
            { id: 'b_visit001', label: 'Visit', target: null, children: [] },
          ]) },
          util: { id: 'sp_util', doc: menu([{ id: 'b_hours001', label: 'Hours', target: null, children: [] }]) },
          links: { id: 'sp_links', doc: menu([{ id: 'b_group001', label: 'Group', target: null, children: [] }]) },
          legal: { id: 'sp_legal', doc: menu([{ id: 'b_terms001', label: 'Terms', target: link('/terms'), children: [] }]) },
          more: { id: 'sp_more', doc: menu([{ id: 'b_plain001', label: 'Plain', target: null, children: [] }]) },
        },
        pagesById: {},
        media: {},
        embeds: {},
        pluginChrome: { hh: headerBuilt.chrome, ff: footerBuilt.chrome },
      },
    })
    const slice = (tag: 'header' | 'footer', id: string) => {
      const found = rendered.html.match(new RegExp(`<${tag}\\b[^>]*\\bdata-chrome-plugin="${id}"[\\s\\S]*?</${tag}>`))
      expect(found, `${tag} ${id}`).not.toBeNull()
      return found![0]
    }
    const headerHtml = slice('header', 'hh')
    const footerHtml = slice('footer', 'ff')
    const bare = /<a\b(?![^>]*\bhref=)[^>]*>/
    expect(headerHtml.match(/<a class="hh-mark"[^>]*>Highlighted<\/a>/g)).toHaveLength(2)
    expect(headerHtml.match(/>Highlighted</g)).toHaveLength(2)
    expect(headerHtml.match(/<span class="hh-plain">Visit<\/span>/g)).toHaveLength(2)
    expect(headerHtml).toContain('<span class="hh-plain">Hours</span>')
    expect(headerHtml).not.toMatch(bare)
    expect(footerHtml).toContain('<span class="ff-plain">Group</span>')
    expect(footerHtml).toContain('<span class="ff-plain">Plain</span>')
    expect(footerHtml).toContain('<a class="ff-link" href="/terms">Terms</a>')
    expect(footerHtml).not.toMatch(bare)
  })

  it('refuses bad input and pins a range for this core minor', () => {
    expect(scaffoldProblems({ id: 'Bad Id' }).length).toBeGreaterThan(0)
    expect(scaffoldProblems({ id: 'ok-id', category: 'Nope' as never }).length).toBeGreaterThan(0)
    expect(scaffoldProblems({ id: 'ok-id', type: 'sidebar' as never })).toContain('type: use block, header or footer.')
    expect(() => scaffoldPlugin({ id: 'ok-id', type: 'sidebar' as never })).toThrow(/type: use block, header or footer/)
    expect(scaffoldProblems({ id: 'ok-id', type: 'header', block: 'Note', label: 'L', category: 'Text', heading: 'H' })).toEqual([
      'block: only for a block plugin.',
      'label: only for a block plugin.',
      'category: only for a block plugin.',
      'heading: only for a block plugin.',
    ])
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

  it('scaffolds a header, a footer and a block, and refuses a bad or bare --type', () => {
    const root = mkdtempSync(join(tmpdir(), 'sbp-'))
    const out: string[] = []
    const err: string[] = []
    const log = (s: string) => out.push(s)
    const error = (s: string) => err.push(s)
    const header = join(root, 'acme-header')
    expect(main([header, '--type', 'header'], log, error)).toBe(0)
    expect(JSON.parse(readFileSync(join(header, 'plugin.json'), 'utf8')).slot).toBe('header')
    expect(out.some((line) => line.includes('header plugin passes'))).toBe(true)
    expect(out.some((line) => line.includes('0 block(s)'))).toBe(false)
    const footer = join(root, 'acme-footer')
    expect(main([footer, '--type', 'footer'], log, error)).toBe(0)
    expect(JSON.parse(readFileSync(join(footer, 'plugin.json'), 'utf8')).slot).toBe('footer')
    expect(out.some((line) => line.includes('footer plugin passes'))).toBe(true)
    const block = join(root, 'acme-note')
    expect(main([block, '--type', 'block'], log, error)).toBe(0)
    const manifest = JSON.parse(readFileSync(join(block, 'plugin.json'), 'utf8'))
    expect(manifest.blocks[0].type).toBe('Note')
    expect(manifest.slot).toBeUndefined()
    expect(out.some((line) => line.includes('1 block(s) pass'))).toBe(true)
    for (const args of [['--type', 'sidebar'], ['--type'], ['--type', '--name']]) {
      const dir = join(root, args.join('-').replace(/[^a-z-]/g, ''))
      expect(main([dir, ...args], log, error)).toBe(2)
      expect(existsSync(dir)).toBe(false)
    }
    expect(err.some((line) => line.includes('--type: use block, header or footer.'))).toBe(true)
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

  it.each(['header', 'footer'] as const)('scaffolds a %s package that validate_plugin accepts', async (type) => {
    const pluginId = `acme-${type}`
    expect(op('scaffold_plugin').input.safeParse({ plugin_id: pluginId, type }).success).toBe(true)
    const { files } = await op('scaffold_plugin').run({} as never, agent('designer'), { plugin_id: pluginId, type } as never) as { files: Record<string, string> }
    const ok = await op('validate_plugin').run({} as never, agent('designer'), { files } as never) as Record<string, unknown>
    expect(ok).toMatchObject({ ok: true, pluginId, trust: 'self' })
    expect(JSON.parse(files['plugin.json']!).slot).toBe(type)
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
