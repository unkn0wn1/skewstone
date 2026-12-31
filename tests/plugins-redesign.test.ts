import { readFileSync } from 'node:fs'
import { ref } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { listPluginUsage } from '../server/repos/plugins'
import { chromeCatalog, pluginCatalog } from '../server/services/plugins/catalog'
import { installPluginArchive } from '../server/services/plugins/install'
import { listPlugins, savePluginCss, savePluginSettings } from '../server/services/plugins/lifecycle'
import { clearPluginRuntimes } from '../server/services/plugins/runtime'
import { applyPageOps, binPage, createPage } from '../server/services/pages'
import { createSitePart, editSitePart, getSitePart } from '../server/services/site-parts'
import { newId } from '../shared/ids'
import { writeTarGz } from '../shared/plugins/archive'
import {
  classifyPluginType,
  describePermission,
  directiveLabel,
  formatByteSize,
  humanizeSettingKey,
  settingFieldLabel,
  singularListLabel,
} from '../shared/plugins/labels'
import { parseManifest } from '../shared/plugins/manifest'
import { compileObjectSchema } from '../shared/plugins/schema-subset'
import { coreRangeFor } from '../shared/plugins/semver'
import { usePluginFilters, usageSummaryLabel } from '../app/composables/usePluginFilters'
import type { PluginsRow } from '../app/composables/usePlugins'
import { drain, PUBLISH_ALL, world } from './agent-helpers'

afterEach(() => {
  clearPluginRuntimes()
})

function pack(files: { path: string; content: string }[]): Buffer {
  return writeTarGz(files.map((f) => ({ path: f.path, bytes: Buffer.from(f.content, 'utf8') })))
}

describe('plugin labels, permissions and classification helpers', () => {
  it('humanizes camelCase and snake_case keys while preserving acronyms and rewriting Href/Url', () => {
    expect(humanizeSettingKey('showUtilityTab')).toBe('Show utility tab')
    expect(humanizeSettingKey('ctaLabel')).toBe('CTA label')
    expect(humanizeSettingKey('menuLabel')).toBe('Menu label')
    expect(humanizeSettingKey('newsletterHref')).toBe('Newsletter link')
    expect(humanizeSettingKey('showSocial')).toBe('Show social')
    expect(humanizeSettingKey('badgesTitle')).toBe('Badges title')
    expect(humanizeSettingKey('apiUrl')).toBe('API link')
    expect(humanizeSettingKey('ctaHref')).toBe('CTA link')
    expect(humanizeSettingKey('showCss')).toBe('Show CSS')
    expect(humanizeSettingKey('id')).toBe('ID')
    expect(humanizeSettingKey('href')).toBe('Link')
    expect(humanizeSettingKey('url')).toBe('URL')
    expect(humanizeSettingKey('custom_css_id')).toBe('Custom CSS ID')
    expect(settingFieldLabel({ key: 'ctaLabel', label: 'Primary CTA' })).toBe('Primary CTA')
    expect(settingFieldLabel({ key: 'ctaLabel' })).toBe('CTA label')
  })

  it('maps known permissions to plain English and flags unknown permissions', () => {
    expect(describePermission('blocks')).toEqual({ key: 'blocks', text: 'Adds sections editors can place on pages', unknown: false })
    expect(describePermission('chrome')).toEqual({ key: 'chrome', text: 'Can replace the site header and footer', unknown: false })
    expect(describePermission('head')).toEqual({ key: 'head', text: 'Can add tags to the top of every page, such as meta tags or styles', unknown: false })
    expect(describePermission('settings')).toEqual({ key: 'settings', text: 'Has settings admins can change', unknown: false })
    const weird = describePermission('quantum_beam')
    expect(weird.unknown).toBe(true)
    expect(weird.text).toContain('quantum_beam')
  })

  it('classifies plugin types, CSP labels, byte sizes and singular list names', () => {
    expect(classifyPluginType({ slot: 'header' })).toEqual({ kind: 'header', label: 'Header', matchesApi: false })
    expect(classifyPluginType({ slot: 'footer' })).toEqual({ kind: 'footer', label: 'Footer', matchesApi: false })
    expect(classifyPluginType({ slot: 'section', blockTypes: ['a/B'], endpoints: [] })).toEqual({ kind: 'page', label: 'Page section', matchesApi: false })
    expect(classifyPluginType({ slot: 'section', blockTypes: ['a/B'], endpoints: [{ name: 'feed' }] })).toEqual({ kind: 'page', label: 'Page section', matchesApi: true })
    expect(classifyPluginType({ slot: 'section', blockTypes: [], endpoints: [{ name: 'feed' }] })).toEqual({ kind: 'api', label: 'API', matchesApi: true })
    expect(directiveLabel('frame')).toBe('Frames (embedded pages)')
    expect(directiveLabel('connect')).toBe('Data connections')
    expect(directiveLabel('head')).toBe('Page head')
    expect(formatByteSize(512)).toBe('512 B')
    expect(formatByteSize(14_028)).toBe('13.7 KB')
    expect(singularListLabel('badges')).toBe('Badge')
    expect(singularListLabel('stories')).toBe('Story')
  })
})

describe('schema metadata and manifest description', () => {
  it('accepts optional label/title and help/description in settings mode and rejects invalid values', () => {
    const compiled = compileObjectSchema(
      {
        type: 'object',
        fields: {
          ctaLabel: { type: 'string', max: 30, label: 'Button text', help: 'Shown on the top right.' },
          showBar: { type: 'boolean', title: 'Show top bar', description: 'Toggles the announcement strip.' },
          badges: {
            type: 'list',
            max: 4,
            label: 'Trust badges',
            item: {
              type: 'object',
              fields: {
                label: { type: 'string', max: 60, label: 'Badge name', help: 'Used as caption.' },
              },
            },
          },
        },
      },
      { path: 'settings', mode: 'settings' },
    )
    expect(compiled.issues).toEqual([])
    expect(compiled.fields[0]).toMatchObject({ name: 'ctaLabel', label: 'Button text', help: 'Shown on the top right.' })
    expect(compiled.fields[1]).toMatchObject({ name: 'showBar', label: 'Show top bar', help: 'Toggles the announcement strip.' })
    expect(compiled.fields[2]?.children?.[0]).toMatchObject({ name: 'label', label: 'Badge name', help: 'Used as caption.' })

    const invalid = compileObjectSchema(
      { type: 'object', fields: { bad: { type: 'string', max: 30, label: '' } } },
      { path: 'settings', mode: 'settings' },
    )
    expect(invalid.issues.length).toBeGreaterThan(0)
  })

  it('accepts optional description on plugin manifests', () => {
    const parsed = parseManifest({
      id: 'desc-header',
      name: 'Described Header',
      description: 'Two-row header with utility navigation.',
      version: '1.0.0',
      sitebuilder: coreRangeFor('0.4.0'),
      permissions: ['chrome'],
      csp: { img: [], frame: [], script: [], connect: [], font: [] },
      slot: 'header',
      chrome: { template: 'header.html' },
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.value.manifest.description).toBe('Two-row header with utility navigation.')
  })
})

describe('plugin usage tracking, script sizes, chrome CSS and builder contracts', () => {
  it('tracks page and site-part usage, script sizes, field labels, chrome CSS, and catalog contracts', async () => {
    const s = await world(PUBLISH_ALL)
    try {
      const headerArchive = pack([
        {
          path: 'plugin.json',
          content: JSON.stringify({
            id: 'two-tier-header',
            name: 'Two-tier Header',
            description: 'Custom two-tier navigation header.',
            version: '0.1.9',
            sitebuilder: coreRangeFor('0.4.0'),
            permissions: ['chrome', 'settings'],
            csp: { img: [], frame: [], script: [], connect: [], font: [] },
            slot: 'header',
            settings: {
              type: 'object',
              fields: {
                showUtilityTab: { type: 'boolean', default: true, label: 'Show utility tab', help: 'Displays the top utility links.' },
                ctaLabel: { type: 'string', max: 30, default: 'Donate' },
              },
            },
            chrome: { template: 'header.html', css: 'header.css' },
          }),
        },
        { path: 'header.html', content: '<header class="hdr">{{settings.ctaLabel}}</header>' },
        { path: 'header.css', content: '.hdr { display: flex; }' },
      ])
      const headerInstall = await installPluginArchive(s.ctx, s.admin, headerArchive, null)
      expect(headerInstall.status).toBe('enabled')

      const apiSectionArchive = pack([
        {
          path: 'plugin.json',
          content: JSON.stringify({
            id: 'sponsor-feed',
            name: 'Sponsor Feed',
            version: '1.0.0',
            sitebuilder: coreRangeFor('0.4.0'),
            permissions: ['blocks', 'settings'],
            csp: { img: ['https://cdn.example.org'], frame: [], script: [], connect: [], font: [] },
            scripts: ['feed.js'],
            settings: {
              type: 'object',
              fields: {
                feedUrl: { type: 'endpoint', endpoint: 'sponsors', label: 'Sponsors API' },
              },
            },
            endpoints: [
              {
                name: 'sponsors',
                method: 'GET',
                params: [{ name: 'species', in: 'query', type: 'string', required: false }],
                response: { type: 'object', fields: { total: { type: 'number', required: true } } },
                example: { total: 12 },
              },
            ],
            blocks: [
              {
                type: 'List',
                v: 1,
                label: 'Sponsor list',
                category: 'Lists',
                props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
                template: 'list.html',
                example: { heading: 'Sponsor an animal' },
                agent: { writable: true, describe: 'Sponsor list block.' },
                money: false,
              },
            ],
            head: [],
          }),
        },
        { path: 'list.html', content: '<section><h2>{{heading}}</h2></section>' },
        { path: 'feed.js', content: 'console.log("sponsor-feed");' },
      ])
      const feedInstall = await installPluginArchive(s.ctx, s.admin, apiSectionArchive, null, { trustScripts: true, confirmOrigins: true })
      expect(feedInstall.status).toBe('enabled')
      await drain(s)

      await savePluginSettings(s.ctx, s.admin, 'sponsor-feed', { feedUrl: '/api/sponsors' })
      // Chrome plugin Custom CSS works without error
      const cssRes = await savePluginCss(s.ctx, s.admin, 'two-tier-header', '.hdr { padding: 12px; }')
      expect(cssRes.css).toBe('.hdr { padding: 12px; }')

      // Wire two-tier-header onto the site header part
      const headerId = createSitePart(s.ctx, 'header', 'header', 'Site header')
      const headerPart = getSitePart(s.ctx, headerId)
      editSitePart(s.ctx, s.admin, headerId, headerPart.revision, { ...headerPart.doc, pluginId: 'two-tier-header' })

      // Place sponsor-feed/List onto a page
      const created = createPage(s.ctx, s.admin, { title: 'Sponsor an animal', slug: 'sponsor-an-animal', template: 'standard' })
      applyPageOps(s.ctx, s.admin, created.page.id, created.page.draftRevision, [
        { op: 'add_block', block: { id: newId('block'), type: 'sponsor-feed/List', props: { heading: 'Sponsor now' } } },
      ])

      const listed = listPlugins(s.ctx, s.admin)
      const headerItem = listed.plugins.find((p) => p.pluginId === 'two-tier-header')!
      const feedItem = listed.plugins.find((p) => p.pluginId === 'sponsor-feed')!

      expect(headerItem.description).toBe('Custom two-tier navigation header.')
      expect(headerItem.css).toBe('.hdr { padding: 12px; }')
      expect(headerItem.settings[0]).toMatchObject({ key: 'showUtilityTab', label: 'Show utility tab', help: 'Displays the top utility links.' })
      expect(headerItem.usage.sitePartCount).toBe(1)
      expect(headerItem.usage.siteParts[0]).toMatchObject({ kind: 'header', href: `/site-parts/${headerId}`, inDraft: true })

      expect(feedItem.usage.pageCount).toBe(1)
      expect(feedItem.usage.pages[0]).toMatchObject({
        pageId: created.page.id,
        title: 'Sponsor an animal',
        href: `/pages/${created.page.id}`,
        inDraft: true,
        blocks: [{ type: 'sponsor-feed/List', label: 'Sponsor list', count: 1 }],
      })
      expect(feedItem.scriptFiles).toEqual([
        { path: 'feed.js', url: '/plugins/sponsor-feed/feed.js', size: Buffer.byteLength('console.log("sponsor-feed");', 'utf8') },
      ])

      // Verify repo usage directly too
      const directUsage = listPluginUsage(s.ctx.db, s.ctx.siteId, ['sponsor-feed', 'two-tier-header'])
      expect(directUsage.get('sponsor-feed')?.pageCount).toBe(1)
      expect(directUsage.get('two-tier-header')?.sitePartCount).toBe(1)

      // Verify Builder pluginCatalog + chromeCatalog carry contract metadata
      const blocks = pluginCatalog(s.ctx.registry, s.ctx)
      const feedBlock = blocks.find((b) => b.type === 'sponsor-feed/List')!
      expect(feedBlock.pluginId).toBe('sponsor-feed')
      expect(feedBlock.pluginName).toBe('Sponsor Feed')
      expect(feedBlock.pluginVersion).toBe('1.0.0')
      expect(feedBlock.endpoints?.[0]).toMatchObject({
        name: 'sponsors',
        method: 'GET',
        configuredUrl: '/api/sponsors',
      })
      expect(feedBlock.scriptFiles).toEqual([
        { path: 'feed.js', url: '/plugins/sponsor-feed/feed.js', size: Buffer.byteLength('console.log("sponsor-feed");', 'utf8') },
      ])
      expect(feedBlock.origins).toEqual([{ directive: 'img', origin: 'https://cdn.example.org' }])

      const chrome = chromeCatalog(s.ctx)
      const headerChrome = chrome.find((c) => c.pluginId === 'two-tier-header')!
      expect(headerChrome.pluginName).toBe('Two-tier Header')
      expect(headerChrome.pluginVersion).toBe('0.1.9')
      expect(headerChrome.endpoints).toEqual([])
      expect(headerChrome.scriptFiles).toEqual([])
      // Saving a partial subset of settings preserves untouched keys (shallow merge) and updates endpoint configuredUrl
      await savePluginSettings(s.ctx, s.admin, 'two-tier-header', { ctaLabel: 'Give now' })
      const afterPartial = listPlugins(s.ctx, s.admin).plugins.find((p) => p.pluginId === 'two-tier-header')!
      expect(afterPartial.settings.find((f) => f.key === 'showUtilityTab')?.value).toBe(true)
      expect(afterPartial.settings.find((f) => f.key === 'ctaLabel')?.value).toBe('Give now')

      await savePluginSettings(s.ctx, s.admin, 'sponsor-feed', { feedUrl: '/api/v2/sponsors' })
      const refreshedFeedBlock = pluginCatalog(s.ctx.registry, s.ctx).find((b) => b.type === 'sponsor-feed/List')!
      expect(refreshedFeedBlock.endpoints?.[0]?.configuredUrl).toBe('/api/v2/sponsors')

      // Soft-deleted pages are excluded from listPluginUsage counts
      const deletedPage = createPage(s.ctx, s.admin, { title: 'Binned sponsor page', slug: 'binned-sponsor', template: 'standard' })
      applyPageOps(s.ctx, s.admin, deletedPage.page.id, deletedPage.page.draftRevision, [
        { op: 'add_block', block: { id: newId('block'), type: 'sponsor-feed/List', props: { heading: 'Binned' } } },
      ])
      expect(listPluginUsage(s.ctx.db, s.ctx.siteId, ['sponsor-feed']).get('sponsor-feed')?.pageCount).toBe(2)
      binPage(s.ctx, s.admin, deletedPage.page.id)
      expect(listPluginUsage(s.ctx.db, s.ctx.siteId, ['sponsor-feed']).get('sponsor-feed')?.pageCount).toBe(1)

      // PluginContractSummary uses no v-html and gates the settings link behind plugin.configure capability
      const summarySrc = readFileSync(new URL('../app/components/plugins/PluginContractSummary.vue', import.meta.url), 'utf8')
      expect(summarySrc).not.toContain('v-html')
      expect(summarySrc).toContain("capabilities.can('plugin.configure')")
      expect(summarySrc).toContain('v-if="canConfigure"')
      expect(summarySrc).toContain('Not configured yet.')
    } finally {
      s.sqlite.close()
    }
  })
})

describe('usePluginFilters', () => {
  const sample: PluginsRow[] = [
    {
      id: '1', pluginId: 'zeta', name: 'Zeta Section', version: '1.0.0', trust: 'Self-installed',
      permissions: ['blocks'], origins: [], scripts: ['z.js'], status: 'enabled', settings: [],
      endpoints: [{ name: 'feed', method: 'GET', params: [], response: { type: 'object', fields: {} }, example: {} }],
      blockTypes: ['zeta/Card'], slot: 'section', css: '',
      usage: { pageCount: 3, sitePartCount: 0, pages: [], siteParts: [] },
    },
    {
      id: '2', pluginId: 'alpha-header', name: 'Alpha Header', version: '0.1.9', trust: 'Official',
      permissions: ['chrome'], origins: [], scripts: [], status: 'pending_owner', settings: [],
      endpoints: [], blockTypes: [], slot: 'header', css: '',
      usage: { pageCount: 0, sitePartCount: 1, pages: [], siteParts: [{ sitePartId: 'sp1', kind: 'header', label: 'Header', inDraft: true, live: true, href: '/site-parts/sp1' }] },
    },
    {
      id: '3', pluginId: 'beta-footer', name: 'Beta Footer', version: '0.2.1', trust: 'Official',
      permissions: ['chrome'], origins: [], scripts: [], status: 'disabled', settings: [],
      endpoints: [], blockTypes: [], slot: 'footer', css: '',
      usage: { pageCount: 0, sitePartCount: 0, pages: [], siteParts: [] },
    },
  ]

  it('sorts pending_owner first by default, filters by search/type/status, and formats usage summaries', () => {
    const f = usePluginFilters(ref(sample))
    expect(f.filtered.value.map((p) => p.pluginId)).toEqual(['alpha-header', 'beta-footer', 'zeta'])
    expect(f.hasPendingOwner.value).toBe(true)
    expect(usageSummaryLabel(sample[0]!)).toBe('3 pages')
    expect(usageSummaryLabel(sample[1]!)).toBe('Site header')
    expect(usageSummaryLabel(sample[2]!)).toBe('Not used')

    f.typeFilter.value = 'api'
    expect(f.filtered.value.map((p) => p.pluginId)).toEqual(['zeta'])

    f.clearFilters()
    f.search.value = 'beta'
    expect(f.filtered.value.map((p) => p.pluginId)).toEqual(['beta-footer'])

    f.clearFilters()
    f.toggleSort('usage')
    expect(f.filtered.value.map((p) => p.pluginId)).toEqual(['zeta', 'alpha-header', 'beta-footer'])
  })
})
