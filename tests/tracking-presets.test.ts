import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, sites } from '../server/db/schema'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { buildCsp, renderAnalyticsJs, renderPageHtml } from '../server/services/render'
import { emptyPageDoc } from '../shared/page'
import { richTextFromParagraphs } from '../shared/richtext'
import { builtInConsentBanner, readSettings, siteSettingsSchema, type TrackingSettings } from '../shared/settings'
import { callOperation, code, world } from './agent-helpers'
import { setup } from './helpers'

const REASON = 'The owner asked for this in the chat.'
const UMAMI_ID = '94db1cb1-74f4-4a40-ad6c-962362670409'
const MATOMO = { preset: 'matomo' as const, baseUrl: 'https://matomo.example.org', siteId: '1' }
const UMAMI = { preset: 'umami' as const, baseUrl: 'https://umami.example.org', websiteId: UMAMI_ID }
const UMAMI_CLOUD = { preset: 'umami' as const, baseUrl: 'https://cloud.umami.is', websiteId: UMAMI_ID }
const FATHOM = { preset: 'fathom' as const, siteId: 'ABCDEFG' }

const EMPTY: TrackingSettings = { ga4: null, gtm: null, plausible: null, cookiebot: null }

function withScripts(scripts: TrackingSettings['scripts'], extra: Partial<TrackingSettings> = {}): TrackingSettings {
  return { ...EMPTY, ...extra, scripts }
}

function httpsHosts(csp: string, directive: string): string[] {
  const part = csp.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${directive} `)) ?? ''
  return part.split(/\s+/).filter((token) => token.startsWith('https://')).sort()
}

function addedHosts(next: string, base: string, directive: string): string[] {
  const before = new Set(httpsHosts(base, directive))
  return httpsHosts(next, directive).filter((host) => !before.has(host))
}

const bag = { scriptSrcs: new Set(), styleSrcs: new Set(), frameSrcs: new Set(), imgSrcs: new Set(), fontSrcs: new Set(), connectSrcs: new Set(), scriptHashes: new Set(), needsVirtuousEmbed: false } as unknown as Parameters<typeof buildCsp>[0]

function pageFor(tracking: TrackingSettings) {
  const doc = emptyPageDoc('Home')
  doc.blocks = [{ id: 'b_text1', type: 'RichText', v: 1, props: { content: richTextFromParagraphs(['Hello']) } }]
  return renderPageHtml({
    doc,
    pageId: 'pg_home',
    versionId: 'ver_1',
    path: '/',
    site: {
      name: 'Example charity',
      origin: 'https://example.org',
      titlePattern: '{page} | {site}',
      allowIndexing: true,
      defaultSocialImage: null,
      tracking,
      header: null,
      footer: null,
      banner: null,
      menus: {},
      pagesById: {},
      media: {},
      embeds: {},
    },
  })
}

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

describe('tracking preset validation', () => {
  it('accepts a Matomo origin and site id, an Umami origin and website id, and a Fathom site id', () => {
    const parsed = siteSettingsSchema.parse({ tracking: { scripts: [MATOMO, UMAMI, UMAMI_CLOUD, FATHOM] } })
    expect(parsed.tracking.scripts).toEqual([MATOMO, UMAMI, UMAMI_CLOUD, FATHOM])
  })

  it('rejects a base URL that is not an https origin, and a site id in the wrong shape', () => {
    const bad = [
      { preset: 'matomo', baseUrl: 'http://matomo.example.org', siteId: '1' },
      { preset: 'matomo', baseUrl: 'https://matomo.example.org/matomo', siteId: '1' },
      { preset: 'matomo', baseUrl: 'https://matomo.example.org/', siteId: '1' },
      { preset: 'matomo', baseUrl: 'https://user:pass@matomo.example.org', siteId: '1' },
      { preset: 'matomo', baseUrl: 'https://matomo.example.org?x=1', siteId: '1' },
      { preset: 'matomo', baseUrl: 'https://matomo.example.org', siteId: '0' },
      { preset: 'matomo', baseUrl: 'https://matomo.example.org', siteId: '01' },
      { preset: 'umami', baseUrl: 'https://umami.example.org', websiteId: 'not-a-uuid' },
      { preset: 'fathom', siteId: 'abc' },
      { preset: 'fathom', siteId: 'ABCDEFG!' },
      { src: 'http://x.example/a.js' },
    ]
    for (const scripts of bad) {
      expect(siteSettingsSchema.safeParse({ tracking: { scripts: [scripts] } }).success, JSON.stringify(scripts)).toBe(false)
    }
  })

  it('accepts a non-default https port and a lowercase Fathom id', () => {
    const parsed = siteSettingsSchema.parse({
      tracking: {
        scripts: [
          { preset: 'matomo', baseUrl: 'https://matomo.example.org:8443', siteId: '12' },
          { preset: 'fathom', siteId: 'abcdefg' },
        ],
      },
    })
    expect(parsed.tracking.scripts).toEqual([
      { preset: 'matomo', baseUrl: 'https://matomo.example.org:8443', siteId: '12' },
      { preset: 'fathom', siteId: 'abcdefg' },
    ])
  })
})

describe('tracking preset output', () => {
  const baseCsp = buildCsp(bag, EMPTY)

  it('Matomo waits for consent and the page allows only that origin for scripts, connections and images', async () => {
    const tracking = withScripts([MATOMO])
    expect(builtInConsentBanner(tracking)).toBe(true)
    const js = renderAnalyticsJs(tracking)!
    const beforeTags = js.slice(0, js.indexOf('function loadTags'))
    expect(beforeTags).not.toContain('matomo.example.org')
    expect(js).toContain('function loadTags')
    expect(js).toContain('https://matomo.example.org/matomo.js')
    expect(js).toContain('https://matomo.example.org/matomo.php')
    expect(js).toContain('["setSiteId","1"]')
    expect(js.split('\n').filter((line) => line === 'loadTags();')).toEqual([])
    expect(js).toContain('gtag("consent","default"')

    const csp = buildCsp(bag, tracking)
    expect(addedHosts(csp, baseCsp, 'script-src')).toEqual(['https://matomo.example.org'])
    expect(addedHosts(csp, baseCsp, 'connect-src')).toEqual(['https://matomo.example.org'])
    expect(addedHosts(csp, baseCsp, 'img-src')).toEqual(['https://matomo.example.org'])
    expect(addedHosts(csp, baseCsp, 'frame-src')).toEqual([])
    expect(addedHosts(csp, baseCsp, 'style-src')).toEqual([])

    const page = await pageFor(tracking)
    expect(page.html).toContain('<script src="/analytics.js" defer></script>')
    expect(page.html).toContain('https://matomo.example.org')
    expect(page.html).toContain('.sk-consent')
    expect(page.html).not.toContain('matomo.js')
    expect(addedHosts(page.csp, baseCsp, 'script-src')).toEqual(['https://matomo.example.org'])
    expect(addedHosts(page.csp, baseCsp, 'connect-src')).toEqual(['https://matomo.example.org'])
    expect(addedHosts(page.csp, baseCsp, 'img-src')).toEqual(['https://matomo.example.org'])
    expect(page.html).toContain(`content="${page.csp.replace(/"/g, '&quot;')}"`)
  })

  it('Matomo still waits when Google tags load before consent, and loads immediately when consent is off', () => {
    const early = withScripts([MATOMO], { ga4: 'G-ABC123XYZ', tagsBeforeConsent: true })
    const earlyJs = renderAnalyticsJs(early)!
    const googleFn = earlyJs.slice(earlyJs.indexOf('function loadGoogle'), earlyJs.indexOf('function loadTags'))
    expect(googleFn).not.toContain('matomo.example.org')
    expect(earlyJs.slice(earlyJs.indexOf('function loadTags'))).toContain('matomo.example.org')
    expect(earlyJs.split('\n').filter((line) => line === 'loadTags();')).toEqual([])
    expect(earlyJs.split('\n')).toContain('loadGoogle();')

    const quiet = withScripts([MATOMO], { consent: 'none' })
    expect(builtInConsentBanner(quiet)).toBe(false)
    const quietJs = renderAnalyticsJs(quiet)!
    expect(quietJs.split('\n')).toContain('loadTags();')
    expect(quietJs).not.toContain('gtag("consent","default"')
    expect(quietJs).toContain('https://matomo.example.org/matomo.js')
  })

  it('self-hosted Umami loads straight away and the page allows that origin for scripts and connections only', async () => {
    const tracking = withScripts([UMAMI])
    expect(builtInConsentBanner(tracking)).toBe(false)
    const js = renderAnalyticsJs(tracking)!
    expect(js).not.toContain('function loadTags')
    expect(js).not.toContain('gtag("consent","default"')
    expect(js).toContain(`u.setAttribute("data-website-id",${JSON.stringify(UMAMI_ID)})`)
    expect(js).toContain('https://umami.example.org/script.js')

    const csp = buildCsp(bag, tracking)
    expect(addedHosts(csp, baseCsp, 'script-src')).toEqual(['https://umami.example.org'])
    expect(addedHosts(csp, baseCsp, 'connect-src')).toEqual(['https://umami.example.org'])
    expect(addedHosts(csp, baseCsp, 'img-src')).toEqual([])
    expect(addedHosts(csp, baseCsp, 'frame-src')).toEqual([])

    const page = await pageFor(tracking)
    expect(page.html).toContain('<script src="/analytics.js" defer></script>')
    expect(page.html).toContain('https://umami.example.org')
    expect(page.html).not.toContain('gateway.umami.is')
    expect(page.html).not.toContain('.sk-consent')
    expect(page.csp).toBe(csp)
  })

  it('Umami Cloud allows the script host and the collect host, and no others', async () => {
    const tracking = withScripts([UMAMI_CLOUD])
    expect(builtInConsentBanner(tracking)).toBe(false)
    const js = renderAnalyticsJs(tracking)!
    expect(js).toContain('https://cloud.umami.is/script.js')
    expect(js).not.toContain('gateway.umami.is')

    const csp = buildCsp(bag, tracking)
    expect(addedHosts(csp, baseCsp, 'script-src')).toEqual(['https://cloud.umami.is'])
    expect(addedHosts(csp, baseCsp, 'connect-src')).toEqual(['https://gateway.umami.is'])
    expect(addedHosts(csp, baseCsp, 'img-src')).toEqual([])

    const page = await pageFor(tracking)
    expect(page.html).toContain('https://cloud.umami.is')
    expect(page.html).toContain('https://gateway.umami.is')
    expect(page.csp).toBe(csp)
  })

  it('Fathom loads straight away and the page allows only cdn.usefathom.com for scripts, images and connections', async () => {
    const tracking = withScripts([FATHOM])
    expect(builtInConsentBanner(tracking)).toBe(false)
    const js = renderAnalyticsJs(tracking)!
    expect(js).not.toContain('function loadTags')
    expect(js).toContain('f.setAttribute("data-site","ABCDEFG")')
    expect(js).toContain('https://cdn.usefathom.com/script.js')
    expect(js).not.toContain('matomo')
    expect(js).not.toContain('umami')

    const csp = buildCsp(bag, tracking)
    expect(addedHosts(csp, baseCsp, 'script-src')).toEqual(['https://cdn.usefathom.com'])
    expect(addedHosts(csp, baseCsp, 'img-src')).toEqual(['https://cdn.usefathom.com'])
    expect(addedHosts(csp, baseCsp, 'connect-src')).toEqual(['https://cdn.usefathom.com'])
    expect(addedHosts(csp, baseCsp, 'frame-src')).toEqual([])
    expect(addedHosts(csp, baseCsp, 'font-src')).toEqual([])

    const page = await pageFor(tracking)
    expect(page.html).toContain('<script src="/analytics.js" defer></script>')
    expect(page.html).toContain('https://cdn.usefathom.com')
    expect(page.html).not.toContain('script.js" data-site')
    expect(page.html).not.toContain('.sk-consent')
    expect(page.csp).toBe(csp)
  })
})

describe('tracking presets through update_settings', () => {
  it('an admin token sets each preset, a publisher token cannot, and undo puts the previous scripts back', async () => {
    const w = await world()
    const cases = [
      { snake: { preset: 'matomo', base_url: 'https://matomo.example.org', site_id: '1' }, stored: MATOMO },
      { snake: { preset: 'umami', base_url: 'https://umami.example.org', website_id: UMAMI_ID }, stored: UMAMI },
      { snake: { preset: 'fathom', site_id: 'ABCDEFG' }, stored: FATHOM },
    ]
    for (const item of cases) {
      const saved = callOperation(w.ctx, w.agent, 'update_settings', { patch: { tracking: { scripts: [item.snake] } }, reason: REASON }) as { settings: { tracking: TrackingSettings } }
      expect(saved.settings.tracking.scripts).toEqual([item.stored])
      expect(readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).tracking.scripts).toEqual([item.stored])
    }

    expect(await code(() => callOperation(w.ctx, w.agent, 'update_settings', {
      patch: { tracking: { scripts: [{ preset: 'matomo', base_url: 'http://matomo.example.org', site_id: '1' }] } },
      reason: REASON,
    }))).toBe('validation_failed')
    expect(await code(() => callOperation(w.ctx, w.agent, 'update_settings', {
      patch: { tracking: { scripts: [{ preset: 'fathom', siteId: 'ABCDEFG' }] } },
      reason: REASON,
    }))).toBe('validation_failed')

    const row = w.ctx.db.select().from(changes).where(eq(changes.kind, 'snapshot')).orderBy(changes.createdAt).all().at(-1)!
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put tracking back.' })
    expect(readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).tracking.scripts ?? []).toEqual([UMAMI])

    invoke(w.ctx, guiPrincipal(w.admin), 'update_settings', { tracking: { scripts: [MATOMO] } })
    expect(readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).tracking.scripts).toEqual([MATOMO])

    const made = createAgentToken(w.ctx, w.publisher, { name: 'Pat', access: 'draft', rules: [] })
    const publisher = authenticateAgent(w.ctx, made.secret, null)
    expect(await code(() => callOperation(w.ctx, publisher, 'update_settings', {
      patch: { tracking: { scripts: [{ preset: 'fathom', site_id: 'ABCDEFG' }] } },
      reason: REASON,
    }))).toBe('forbidden')
    expect(readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).tracking.scripts).toEqual([MATOMO])
  })
})
