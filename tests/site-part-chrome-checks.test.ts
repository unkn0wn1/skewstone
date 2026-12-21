import { afterEach, describe, expect, it } from 'vitest'
import { plugins } from '../server/db/schema'
import { clearPluginRuntimes, replacePluginRuntimes, type PluginChromeRuntime } from '../server/services/plugins/runtime'
import { sitePartChecks } from '../server/services/site-parts/draft'
import { createSitePart, editSitePart } from '../server/services/site-parts'
import { newId } from '../shared/ids'
import { defaultSitePartDoc, type FooterDoc, type HeaderDoc } from '../shared/site-parts'
import { setup } from './helpers'

afterEach(() => {
  clearPluginRuntimes()
})

function insertPlugin(
  s: ReturnType<typeof setup>,
  pluginId: string,
  slot: 'section' | 'header' | 'footer',
  status: 'enabled' | 'disabled' | 'pending_owner',
  statusMessage: string | null = null,
) {
  const now = s.ctx.now().toISOString()
  s.ctx.db.insert(plugins).values({
    id: newId('plugin', s.ctx.now().getTime()),
    siteId: s.ctx.siteId,
    pluginId,
    name: pluginId,
    version: '1.0.0',
    coreRange: '>=0.4.0 <0.5.0',
    contentHash: 'ab'.repeat(32),
    trust: 'self',
    signingKeyId: null,
    status,
    statusMessage,
    manifestJson: { id: pluginId, slot, blocks: [] },
    permissionsJson: slot === 'section' ? ['blocks'] : ['chrome'],
    cspJson: { img: [], frame: [], script: [], connect: [], font: [] },
    installedBy: s.admin.id,
    installedAt: now,
    updatedAt: now,
  }).run()
}

function loadRuntime(siteId: string, pluginId: string, slot: 'header' | 'footer') {
  const runtime: PluginChromeRuntime = {
    pluginId,
    slot,
    overHero: false,
    css: '',
    head: [],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    scripts: [],
    settings: {},
    render: (() => null) as unknown as PluginChromeRuntime['render'],
  }
  replacePluginRuntimes([], siteId, [runtime])
}

function header(pluginId: string | null): HeaderDoc {
  return { ...(defaultSitePartDoc('header') as HeaderDoc), pluginId }
}

function footer(pluginId: string | null): FooterDoc {
  return { ...(defaultSitePartDoc('footer') as FooterDoc), pluginId }
}

describe('chrome plugin warnings on a site part', () => {
  it('stays quiet for the built-in part and for a loaded plugin of the right slot', () => {
    const s = setup()
    insertPlugin(s, 'harbour-header', 'header', 'enabled')
    loadRuntime(s.ctx.siteId, 'harbour-header', 'header')
    expect(sitePartChecks(s.ctx, 'header', header(null)).warnings).toEqual([])
    expect(sitePartChecks(s.ctx, 'header', header('')).warnings).toEqual([])
    const loaded = sitePartChecks(s.ctx, 'header', header('harbour-header'))
    expect(loaded.blocking).toEqual([])
    expect(loaded.warnings.filter((warning) => warning.path === 'pluginId')).toEqual([])
  })

  it('warns when the plugin is missing, and the warning is not blocking', () => {
    const s = setup()
    const checks = sitePartChecks(s.ctx, 'header', header('gone-header'))
    expect(checks.blocking).toEqual([])
    expect(checks.warnings).toContainEqual({
      path: 'pluginId',
      message: 'Header plugin "gone-header" is not installed. The built-in header will be used instead.',
    })
    expect(sitePartChecks(s.ctx, 'footer', footer('gone-footer')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Footer plugin "gone-footer" is not installed. The built-in footer will be used instead.',
    })
  })

  it('warns when the plugin is turned off, including a boot message', () => {
    const s = setup()
    insertPlugin(s, 'harbour-header', 'header', 'disabled')
    expect(sitePartChecks(s.ctx, 'header', header('harbour-header')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Header plugin "harbour-header" is turned off. The built-in header will be used instead.',
    })
    insertPlugin(s, 'harbour-footer', 'footer', 'disabled', 'The template failed to compile.')
    expect(sitePartChecks(s.ctx, 'footer', footer('harbour-footer')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Footer plugin "harbour-footer" is turned off (The template failed to compile.). The built-in footer will be used instead.',
    })
  })

  it('warns when the plugin is waiting for the owner', () => {
    const s = setup()
    insertPlugin(s, 'harbour-header', 'header', 'pending_owner')
    expect(sitePartChecks(s.ctx, 'header', header('harbour-header')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Header plugin "harbour-header" is waiting for owner approval. The built-in header will be used instead.',
    })
  })

  it('warns when the plugin is the wrong slot', () => {
    const s = setup()
    insertPlugin(s, 'note-block', 'section', 'enabled')
    insertPlugin(s, 'harbour-header', 'header', 'enabled')
    loadRuntime(s.ctx.siteId, 'harbour-header', 'header')
    expect(sitePartChecks(s.ctx, 'header', header('note-block')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Plugin "note-block" is not a header plugin. The built-in header will be used instead.',
    })
    expect(sitePartChecks(s.ctx, 'footer', footer('harbour-header')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Plugin "harbour-header" is not a footer plugin. The built-in footer will be used instead.',
    })
  })

  it('warns when an enabled plugin did not load, or loaded for the other slot', () => {
    const s = setup()
    insertPlugin(s, 'harbour-header', 'header', 'enabled')
    expect(sitePartChecks(s.ctx, 'header', header('harbour-header')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Header plugin "harbour-header" did not load. The built-in header will be used instead.',
    })
    loadRuntime(s.ctx.siteId, 'harbour-header', 'footer')
    expect(sitePartChecks(s.ctx, 'header', header('harbour-header')).warnings).toContainEqual({
      path: 'pluginId',
      message: 'Header plugin "harbour-header" did not load. The built-in header will be used instead.',
    })
  })

  it('returns the warning from a draft save and stays quiet once pluginId is cleared', () => {
    const s = setup()
    const headerId = createSitePart(s.ctx, 'header', 'header', 'Header')
    const doc = defaultSitePartDoc('header') as HeaderDoc
    const saved = editSitePart(s.ctx, s.admin, headerId, 0, { ...doc, pluginId: 'gone-header' })
    expect(saved.warnings).toContainEqual({
      path: 'pluginId',
      message: 'Header plugin "gone-header" is not installed. The built-in header will be used instead.',
    })
    const cleared = editSitePart(s.ctx, s.admin, headerId, saved.revision, { ...doc, pluginId: null })
    expect(cleared.doc).toMatchObject({ pluginId: null })
    expect(cleared.warnings.filter((warning) => warning.path === 'pluginId')).toEqual([])
  })
})
