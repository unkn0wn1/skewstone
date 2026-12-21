import { createSSRApp, defineComponent } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import { CssRejected, sanitizeCss } from '../../shared/css/sanitize'
import { PLUGIN_CSS_MAX_BYTES } from '../../shared/plugins/limits'
import { checkPluginFiles } from '../../shared/plugins/check'
import { compileChromeTemplate } from '../../shared/plugins/chrome-template'
import { blockDefinitions, parseManifest } from '../../shared/plugins/manifest'
import { coreRangeFor } from '../../shared/plugins/semver'
import { compileTemplate, TemplateRejected } from '../../shared/plugins/template'
import { judgePluginHtml } from '../../server/services/plugins/render-check'
import { fixtureCoreRange } from '../plugin-core-range'

const chromeRange = coreRangeFor('0.4.0')

const hooks = {
  richtext: () => null,
  image: () => null,
  link: () => null,
}

function chromeManifest(over: Record<string, unknown> = {}) {
  return {
    id: 'harbour-header',
    name: 'Harbour header',
    version: '1.0.0',
    sitebuilder: chromeRange,
    permissions: ['chrome'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    slot: 'header',
    chrome: { template: 'header.html' },
    ...over,
  }
}

function filesOf(html = '<header><a href="/">Home</a></header>', css?: string) {
  const files = new Map<string, Buffer>([['header.html', Buffer.from(html)]])
  if (css) files.set('header.css', Buffer.from(css))
  return files
}

function issuesOf(raw: unknown, files = filesOf()) {
  const parsed = parseManifest(raw, files)
  return parsed.ok ? [] : parsed.issues
}

async function draw(source: string, props: Record<string, unknown>, slot: 'header' | 'footer' = 'header') {
  const render = compileChromeTemplate(source, { slot, settings: [{ name: 'trustLabel', type: 'string' }, { name: 'showTrust', type: 'boolean' }] })
  const app = createSSRApp(defineComponent({
    setup: () => () => render({ props, computed: {}, settings: {}, sectionId: 'chrome-header', blockSlug: 'sbc-harbour-header' }, hooks),
  }))
  return renderToString(app)
}

describe('chrome manifest', () => {
  it('requires chrome permission and a chrome block, and refuses blocks', () => {
    expect(issuesOf(chromeManifest({ permissions: ['blocks'], blocks: [{ type: 'Note' }] })).some((issue) => issue.path === 'permissions' || issue.path === 'blocks')).toBe(true)
    expect(issuesOf(chromeManifest({ permissions: ['blocks', 'chrome'] })).some((issue) => issue.message.includes('blocks permission'))).toBe(true)
    expect(issuesOf(chromeManifest({ slot: 'footer', chrome: { template: 'header.html', overHero: true } })).some((issue) => issue.path === 'chrome.overHero')).toBe(true)
    expect(JSON.stringify(issuesOf(chromeManifest({ slot: 'sidebar' }))).includes('sidebar')).toBe(false)
    const section = issuesOf({
      ...chromeManifest({ slot: 'section', permissions: ['blocks', 'chrome'], chrome: { template: 'header.html' } }),
      blocks: [{
        type: 'Note',
        v: 1,
        label: 'Note',
        category: 'Text',
        props: { type: 'object', fields: {} },
        template: 'header.html',
        example: {},
      }],
    })
    expect(section.some((issue) => issue.path === 'chrome' || issue.path === 'permissions')).toBe(true)
  })

  it('accepts a header package and treats an empty block list as no blocks', () => {
    const parsed = parseManifest(chromeManifest({
      permissions: ['chrome', 'settings'],
      settings: { type: 'object', fields: { trustLabel: { type: 'string', max: 40, default: 'Registered' } } },
      chrome: { template: 'header.html', css: 'header.css', overHero: true },
    }), filesOf('<header>Home</header>', '.bar{color:#123456}'))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.manifest.blocks).toEqual([])
    expect(parsed.value.manifest.chrome).toEqual({ template: 'header.html', css: 'header.css', overHero: true })
    expect(blockDefinitions(parsed.value.manifest, 'self')).toEqual([])
  })

  it('refuses a chrome package whose range still includes 0.3.1', () => {
    const issues = issuesOf(chromeManifest({ sitebuilder: fixtureCoreRange }))
    expect(issues.some((issue) => issue.path === 'sitebuilder')).toBe(true)
  })
})

describe('chrome templates and CSS', () => {
  it('allows a header landmark, a safe link and one nested menu, and rejects unsafe markup', async () => {
    const props = {
      site: { name: 'Harbour', tagline: '', homeUrl: '/', origin: 'https://example.org', logo: null, darkLogo: null, hasLogo: false },
      page: { path: '/give', title: 'Give', isHome: false },
      header: { style: 'simple', appearance: 'light', overHero: true, search: false, menuKey: 'main', utilityMenuKey: '', cta: null, utility: null },
      menus: {
        primary: [{
          id: 'b_give0001',
          label: 'Give',
          href: '/give',
          hasHref: true,
          highlight: true,
          active: true,
          hasChildren: true,
          children: [{ id: 'b_team0001', label: 'Team', href: '/team', active: false, featured: false, image: null }],
        }],
        utility: [],
        links: [],
        legal: [],
        extra: [],
      },
      settings: { trustLabel: 'Charity 1', showTrust: true },
    }
    const html = await draw(`<header>
      {{#menus.primary}}
        {{#highlight}}<span class="is-highlight">{{label}}</span>{{/highlight}}
        <a href="{{href}}" aria-current="page">{{label}}</a>
        {{#children}}<a class="child" href="{{href}}">{{label}}</a>{{/children}}
      {{/menus.primary}}
      {{#settings.showTrust}}<p>{{settings.trustLabel}}</p>{{/settings.showTrust}}
      <button type="button" aria-expanded="false" data-menu="main">Menu</button>
    </header>`, props)
    expect(html).toContain('<header')
    expect(html).toContain('class="is-highlight"')
    expect(html).toContain('>Give</a>')
    expect(html).toContain('class="child" href="/team"')
    expect(html).toContain('Charity 1')
    expect(html).toContain('type="button"')
    expect(html).toContain('data-menu="main"')

    const bad = (source: string) => expect(() => compileChromeTemplate(source, { slot: 'header' })).toThrow(TemplateRejected)
    bad('<header><script>alert(1)</script></header>')
    bad('<header style="color:red">Hi</header>')
    bad('<header onclick="alert(1)">Hi</header>')
    bad('<header><a href="javascript:alert(1)">Hi</a></header>')
    bad('<header><a href="/" target="_self">Hi</a></header>')
    bad('<header><a href="/" rel="opener">Hi</a></header>')
    bad('<header><button type="submit">Go</button></header>')
    bad('<header data-chrome-plugin="x">Hi</header>')
    bad('<header data-sb-plugin="x">Hi</header>')
    bad('<header><iframe src="/"></iframe></header>')
    expect(() => compileTemplate('<footer>Hi</footer>', { fields: [], computed: [] })).toThrow(TemplateRejected)
    expect(() => compileChromeTemplate('<footer>{{#menus.extra}}{{#items}}{{#children}}no{{/children}}{{/items}}{{/menus.extra}}</footer>', { slot: 'footer' })).toThrow(/another list/)
  })

  it('groups details with a written name', async () => {
    const html = await draw('<header><details name="nav-menu"><summary>Menu</summary></details></header>', {})
    expect(html).toContain('<details name="nav-menu">')
    const reject = (source: string, message: string) => {
      expect(() => compileChromeTemplate(source, { slot: 'header' })).toThrow(message)
    }
    reject('<header><details name="main menu"><summary>Menu</summary></details></header>', 'This name is not valid.')
    reject('<header><details name=""><summary>Menu</summary></details></header>', 'This name is not valid.')
    reject('<header><details name="javascript:x"><summary>Menu</summary></details></header>', 'Only a local reference is allowed here.')
    reject('<header><details name="{{site.name}}"><summary>Menu</summary></details></header>', 'This value must be written out.')
    reject('<header name="nav-menu">Hi</header>', 'This attribute is not allowed.')
  })

  it('drops an unsafe href at render time', async () => {
    const html = await draw('<header><a href="{{site.name}}">{{site.name}}</a></header>', {
      site: { name: 'javascript:alert(1)', tagline: '', homeUrl: '/', origin: '', logo: null, darkLogo: null, hasLogo: false },
      page: { path: '/', title: 'Home', isHome: true },
      header: { style: 'simple', appearance: 'light', overHero: false, search: false, menuKey: 'main', utilityMenuKey: '', cta: null, utility: null },
      menus: { primary: [], utility: [], links: [], legal: [], extra: [] },
      settings: {},
    })
    expect(html).not.toContain('href=')
    expect(html).toContain('javascript:alert(1)')
  })

  it('scopes chrome CSS to the plugin and keeps the byte cap', () => {
    const emitted = sanitizeCss('.bar{color:#123456}', { scope: 'chrome', chromePluginId: 'harbour-header', mode: 'emit' })
    expect(emitted).toContain('[data-chrome-plugin="harbour-header"]')
    expect(emitted).toContain('.bar')
    expect(() => sanitizeCss('@import "x.css";', { scope: 'chrome', chromePluginId: 'harbour-header', mode: 'check' })).toThrow(CssRejected)
    expect(() => sanitizeCss('body + .next{color:red}', { scope: 'chrome', chromePluginId: 'harbour-header', mode: 'emit' })).toThrow(/outside the section/)
    const huge = '.a{color:red}'.repeat(PLUGIN_CSS_MAX_BYTES)
    expect(() => sanitizeCss(huge, { scope: 'chrome', chromePluginId: 'harbour-header', mode: 'check' })).toThrow(/bytes/)
    expect(() => sanitizeCss('.a{color:red}', { scope: 'chrome', chromePluginId: 'Not-An-Id', mode: 'check' })).toThrow(/plugin id/)
    try {
      sanitizeCss('.a{color:red}', { scope: 'chrome', chromePluginId: 'Not-An-Id', mode: 'check' })
    } catch (error) {
      expect(String(error)).not.toContain('Not-An-Id')
    }
  })

  it('checks a chrome package and judges rendered markup', () => {
    const html = '<header><a href="/" rel="noopener noreferrer" target="_blank">Home</a></header>'
    const ok = checkPluginFiles({
      'plugin.json': JSON.stringify(chromeManifest()),
      'header.html': html,
    })
    expect(ok.ok).toBe(true)
    const bad = checkPluginFiles({
      'plugin.json': JSON.stringify(chromeManifest()),
      'header.html': '<header><script>no</script></header>',
    })
    expect(bad.ok).toBe(false)
    expect(judgePluginHtml('<html><body><header>Hi</header><style></style></body></html>').ok).toBe(true)
    expect(judgePluginHtml('<html><body><header onclick="x"></header><style></style></body></html>').ok).toBe(false)
    expect(judgePluginHtml('<html><body><header style="color:red"></header><style></style></body></html>').ok).toBe(false)
  })
})
