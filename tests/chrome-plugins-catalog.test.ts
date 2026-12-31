import { afterEach, describe, expect, it } from 'vitest'
import { plugins } from '../server/db/schema'
import { clearPluginRuntimes, replacePluginRuntimes, type PluginChromeRuntime } from '../server/services/plugins/runtime'
import { createSitePart } from '../server/services/site-parts'
import { newId } from '../shared/ids'
import { defaultSitePartDoc, type FooterDoc, type HeaderDoc } from '../shared/site-parts'
import { callOperation, world, type World } from './agent-helpers'

afterEach(() => {
  clearPluginRuntimes()
})

const REASON = 'The owner asked to use this template.'

function call(w: World, name: string, input: Record<string, unknown> = {}) {
  return callOperation(w.ctx, w.agent, name, input) as Record<string, any>
}

function insertPlugin(
  w: World,
  pluginId: string,
  name: string,
  slot: 'section' | 'header' | 'footer',
  status: 'enabled' | 'disabled' | 'pending_owner',
  extra: { overHero?: boolean; settings?: boolean; trust?: 'official' | 'self' } = {},
) {
  const now = w.ctx.now().toISOString()
  w.ctx.db.insert(plugins).values({
    id: newId('plugin', w.ctx.now().getTime()),
    siteId: w.ctx.siteId,
    pluginId,
    name,
    version: '1.2.0',
    coreRange: '>=0.4.0 <0.5.0',
    contentHash: 'cd'.repeat(32),
    trust: extra.trust ?? 'self',
    signingKeyId: null,
    status,
    statusMessage: null,
    manifestJson: {
      id: pluginId,
      slot,
      blocks: [],
      ...(extra.settings ? { settings: { type: 'object', fields: { label: { type: 'string' } } } } : {}),
      ...(slot === 'header' ? { chrome: { template: 'header.html', ...(extra.overHero ? { overHero: true } : {}) } } : {}),
    },
    permissionsJson: slot === 'section' ? ['blocks'] : ['chrome'],
    cspJson: { img: [], frame: [], script: [], connect: [], font: [] },
    installedBy: w.admin.id,
    installedAt: now,
    updatedAt: now,
  }).run()
}

function loadRuntime(siteId: string, pluginId: string, slot: 'header' | 'footer', overHero = false) {
  const runtime: PluginChromeRuntime = {
    pluginId,
    slot,
    overHero,
    css: '',
    head: [],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    scripts: [],
    settings: {},
    render: (() => null) as unknown as PluginChromeRuntime['render'],
  }
  replacePluginRuntimes([], siteId, [runtime])
}

describe('chrome plugin discovery', () => {
  it('lists slot on every installed plugin', async () => {
    const w = await world()
    insertPlugin(w, 'note-block', 'Note', 'section', 'enabled')
    insertPlugin(w, 'harbour-header', 'Harbour header', 'header', 'enabled')
    insertPlugin(w, 'harbour-footer', 'Harbour footer', 'footer', 'disabled')
    const listed = call(w, 'list_plugins').plugins as { pluginId: string; slot: string }[]
    const slot = Object.fromEntries(listed.map((row) => [row.pluginId, row.slot]))
    expect(slot['note-block']).toBe('section')
    expect(slot['harbour-header']).toBe('header')
    expect(slot['harbour-footer']).toBe('footer')
  })

  it('returns loaded header and footer plugins in plugin_catalog and leaves out the rest', async () => {
    const w = await world()
    insertPlugin(w, 'note-block', 'Note', 'section', 'enabled')
    insertPlugin(w, 'harbour-header', 'Harbour header', 'header', 'enabled', { overHero: true, settings: true, trust: 'official' })
    insertPlugin(w, 'harbour-footer', 'Harbour footer', 'footer', 'enabled')
    insertPlugin(w, 'quiet-header', 'Quiet header', 'header', 'disabled', { settings: true })
    insertPlugin(w, 'broken-header', 'Broken header', 'header', 'enabled')
    loadRuntime(w.ctx.siteId, 'harbour-header', 'header', true)
    const second = {
      pluginId: 'harbour-footer',
      slot: 'footer' as const,
      overHero: false,
      css: '',
      head: [],
      csp: { img: [], frame: [], script: [], connect: [], font: [] },
      scripts: [],
      settings: {},
      render: (() => null) as unknown as PluginChromeRuntime['render'],
    }
    replacePluginRuntimes([], w.ctx.siteId, [
      {
        pluginId: 'harbour-header',
        slot: 'header',
        overHero: true,
        css: '',
        head: [],
        csp: { img: [], frame: [], script: [], connect: [], font: [] },
        scripts: [],
        settings: {},
        render: (() => null) as unknown as PluginChromeRuntime['render'],
      },
      second,
    ])
    const catalog = call(w, 'plugin_catalog')
    expect(catalog.blocks.every((block: { slot?: string }) => block.slot === 'section' || block.slot === undefined)).toBe(true)
    expect(catalog.chrome).toEqual([
      {
        pluginId: 'harbour-footer',
        name: 'Harbour footer',
        slot: 'footer',
        trust: 'Self-installed',
        version: '1.2.0',
        overHero: false,
        hasSettings: false,
        pluginName: 'Harbour footer',
        pluginVersion: '1.2.0',
        endpoints: [],
        scripts: [],
        scriptFiles: [],
        origins: [],
      },
      {
        pluginId: 'harbour-header',
        name: 'Harbour header',
        slot: 'header',
        trust: 'Official',
        version: '1.2.0',
        overHero: true,
        hasSettings: true,
        pluginName: 'Harbour header',
        pluginVersion: '1.2.0',
        endpoints: [],
        scripts: [],
        scriptFiles: [],
        origins: [],
      },
    ])
    expect(catalog.defaults).toBeTypeOf('object')
  })

  it('sets and clears a header or footer plugin with set_header, set_footer and edit_site_part', async () => {
    const w = await world()
    createSitePart(w.ctx, 'header', 'header', 'Header')
    const footerId = createSitePart(w.ctx, 'footer', 'footer', 'Footer')

    const headerSet = call(w, 'set_header', { plugin_id: 'harbour-header', reason: REASON })
    expect(headerSet.result.header_now.pluginId).toBe('harbour-header')
    expect(headerSet.result.changed).toContain('pluginId')
    const headerCleared = call(w, 'set_header', { plugin_id: '', change_id: headerSet.change.id, reason: REASON })
    expect(headerCleared.result.header_now.pluginId).toBeNull()
    const headerAgain = call(w, 'set_header', { plugin_id: 'harbour-header', change_id: headerSet.change.id, reason: REASON })
    expect(call(w, 'set_header', { plugin_id: null, change_id: headerAgain.change.id, reason: REASON }).result.header_now.pluginId).toBeNull()

    const footerSet = call(w, 'set_footer', { plugin_id: 'harbour-footer', reason: REASON })
    expect(footerSet.result.footer_now.pluginId).toBe('harbour-footer')
    expect(call(w, 'set_footer', { plugin_id: null, change_id: footerSet.change.id, reason: REASON }).result.footer_now.pluginId).toBeNull()
    expect(call(w, 'set_footer', { plugin_id: '', change_id: footerSet.change.id, reason: REASON }).result.footer_now.pluginId).toBeNull()

    const headerNow = call(w, 'get_site_part', { kind: 'header' }).document as HeaderDoc
    const headerPart = call(w, 'list_site_parts').items.find((item: { kind: string }) => item.kind === 'header')
    const headerDoc = call(w, 'get_site_part_doc', { site_part_id: headerPart.id })
    const headerSaved = call(w, 'edit_site_part', {
      site_part_id: headerPart.id,
      base_revision: headerDoc.revision,
      ops: [{ op: 'replace', doc: { ...headerNow, pluginId: 'harbour-header' } }],
      reason: REASON,
    })
    expect(headerSaved.doc.pluginId).toBe('harbour-header')
    expect(headerSaved.warnings).toContainEqual({
      path: 'pluginId',
      message: 'Header plugin "harbour-header" is not installed. The built-in header will be used instead.',
    })
    const headerGone = call(w, 'edit_site_part', {
      site_part_id: headerPart.id,
      base_revision: headerSaved.revision,
      ops: [{ op: 'replace', doc: { ...headerSaved.doc, pluginId: null } }],
      reason: REASON,
    })
    expect(headerGone.doc.pluginId).toBeNull()
    expect(headerGone.warnings.filter((warning: { path: string }) => warning.path === 'pluginId')).toEqual([])

    const footerDoc = defaultSitePartDoc('footer') as FooterDoc
    const footerRead = call(w, 'get_site_part_doc', { site_part_id: footerId })
    const footerSaved = call(w, 'edit_site_part', {
      site_part_id: footerId,
      base_revision: footerRead.revision,
      ops: [{ op: 'replace', doc: { ...footerDoc, ...footerRead.doc, pluginId: 'harbour-footer' } }],
      reason: REASON,
    })
    expect(footerSaved.doc.pluginId).toBe('harbour-footer')
    const footerGone = call(w, 'edit_site_part', {
      site_part_id: footerId,
      base_revision: footerSaved.revision,
      ops: [{ op: 'replace', doc: { ...footerSaved.doc, pluginId: null } }],
      reason: REASON,
    })
    expect(footerGone.doc.pluginId).toBeNull()
  })
})
