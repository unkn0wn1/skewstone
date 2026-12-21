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
    expect(() => compileChromeTemplate('<footer>{{#menus.extra}}{{#items}}{{#children}}no{{/children}}{{/items}}{{/menus.extra}}</footer>', { slot: 'footer' })).not.toThrow()
    expect(() => compileTemplate('<div>{{#a}}{{#b}}{{#c}}{{#d}}no{{/d}}{{/c}}{{/b}}{{/a}}</div>', {
      surface: 'chrome',
      computed: [],
      fields: [{ name: 'a', type: 'list', children: [{ name: 'b', type: 'list', children: [{ name: 'c', type: 'list', children: [{ name: 'd', type: 'list', children: [{ name: 'name', type: 'string' }] }] }] }] }],
    })).toThrow(/Lists can nest 3 levels/)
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
    reject('<header name="nav-menu">Hi</header>', 'The attribute "name" is not allowed on header.')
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

const menuItem = (over: Record<string, unknown>) => ({
  id: 'item',
  label: 'Item',
  href: '/item',
  hasHref: true,
  highlight: false,
  active: false,
  hasChildren: false,
  children: [],
  ...over,
})

function shellProps(over: Record<string, unknown> = {}) {
  return {
    site: { name: 'Harbour', tagline: '', homeUrl: '/', origin: 'https://example.org', logo: null, darkLogo: null, hasLogo: false },
    page: { path: '/', title: 'Home', isHome: true },
    header: { style: 'simple', appearance: 'light', overHero: false, search: false, menuKey: 'main', utilityMenuKey: '', cta: null, utility: null },
    footer: {
      appearance: 'light',
      layout: 'columns',
      charityNumber: '',
      contactTitle: 'Contact',
      linksTitle: '',
      legalText: '',
      tagline: null,
      contact: { email: 'ada@example.org', phone: '+66 12 345', address: '1 High St' },
      social: [
        { network: 'facebook', url: 'https://facebook.com/ada', label: 'Facebook' },
        { network: 'x', url: 'https://x.com/ada', label: 'X' },
      ],
      text: null,
    },
    menus: {
      primary: [
        menuItem({ id: 'give', label: 'Give', href: '/give', highlight: true, active: true }),
        menuItem({
          id: 'about',
          label: 'About',
          href: '/about',
          hasChildren: true,
          children: [{ id: 'team', label: 'Team', href: '/team', active: false, featured: false, image: null }],
        }),
      ],
      utility: [],
      links: [],
      legal: [],
      extra: [{
        key: 'more',
        title: 'More',
        items: [menuItem({
          id: 'news',
          label: 'News',
          href: '/news',
          hasChildren: true,
          children: [{ id: 'year', label: '2024', href: '/news/2024', active: true, featured: false, image: null }],
        })],
      }],
    },
    settings: {},
    ...over,
  }
}

describe('header and footer template gaps', () => {
  it('renders several classes, conditional state, mailto and tel, nested menus and social networks', async () => {
    const classes = await draw('<header><p class="tth-link tth-parent">Hi</p><nav class="mcf-col mcf-nav">Nav</nav></header>', shellProps())
    expect(classes).toContain('class="tth-link tth-parent"')
    expect(classes).toContain('class="mcf-col mcf-nav"')

    const menu = await draw(`<header>{{#menus.primary}}<a class="tth-link{{#active}} is-active{{/active}}{{#highlight}} is-cta{{/highlight}}" href="{{href}}"{{#active}} aria-current="page"{{/active}}{{^active}} data-quiet="yes"{{/active}}>{{label}}</a>{{/menus.primary}}</header>`, shellProps())
    expect(menu).toContain('class="tth-link is-active is-cta"')
    expect(menu).toContain('aria-current="page"')
    expect(menu).toContain('>Give</a>')
    expect(menu).toContain('class="tth-link"')
    expect(menu).toContain('data-quiet="yes"')
    expect(menu).toContain('>About</a>')
    const links = menu.match(/<a\b[^>]*>[^<]*<\/a>/g) ?? []
    expect(links[0]).toContain('is-active')
    expect(links[0]).toContain('aria-current="page"')
    expect(links[0]).not.toContain('data-quiet')
    expect(links[1]).not.toContain('is-active')
    expect(links[1]).not.toContain('aria-current')
    expect(links[1]).toContain('data-quiet="yes"')

    const contact = await draw('<footer><a href="mailto:{{footer.contact.email}}">Email</a><a href="tel:{{footer.contact.phone}}">Call</a></footer>', shellProps(), 'footer')
    expect(contact).toContain('href="mailto:ada@example.org"')
    expect(contact).toContain('href="tel:+6612345"')

    const nested = await draw('<footer>{{#menus.extra}}{{#items}}{{#children}}<a href="{{href}}">{{label}}</a>{{/children}}{{/items}}{{/menus.extra}}</footer>', shellProps(), 'footer')
    expect(nested).toContain('href="/news/2024"')
    expect(nested).toContain('>2024</a>')

    const social = await draw('<footer>{{#footer.social}}<a class="mcf-social-link social-{{network}}" data-network="{{network}}" href="{{url}}">{{label}}</a>{{/footer.social}}</footer>', shellProps(), 'footer')
    expect(social).toContain('class="mcf-social-link social-facebook"')
    expect(social).toContain('data-network="facebook"')
    expect(social).toContain('class="mcf-social-link social-x"')
    expect(social).toContain('data-network="x"')
  })

  it('renders a class section that starts the class value only when the field is active', async () => {
    const props = shellProps()
    const leading = await draw('<header>{{#menus.primary}}<a class="{{#active}}is-active{{/active}} tth-link" href="{{href}}">{{label}}</a>{{/menus.primary}}</header>', props)
    const only = await draw('<header>{{#menus.primary}}<a class="{{#active}}is-active{{/active}}" href="{{href}}">{{label}}</a>{{/menus.primary}}</header>', props)
    const inverse = await draw('<header>{{#menus.primary}}<a class="{{^active}}is-idle{{/active}}" href="{{href}}">{{label}}</a>{{/menus.primary}}</header>', props)
    const anchors = (html: string) => html.match(/<a\b[^>]*>[^<]*<\/a>/g) ?? []
    const [giveLead, aboutLead] = anchors(leading)
    expect(giveLead).toContain('class="is-active tth-link"')
    expect(aboutLead).toContain('class="tth-link"')
    expect(aboutLead).not.toContain('is-active')
    const [giveOnly, aboutOnly] = anchors(only)
    expect(giveOnly).toContain('class="is-active"')
    expect(aboutOnly).not.toContain('is-active')
    const [giveIdle, aboutIdle] = anchors(inverse)
    expect(giveIdle).not.toContain('is-idle')
    expect(aboutIdle).toContain('class="is-idle"')
    expect(() => compileChromeTemplate('<header><a class="{{active}}" href="/">Hi</a></header>', { slot: 'header' })).toThrow(/A class cannot be only \{\{active\}\}/)
  })

  it('names the tag, attribute, token, section or rule when a template is refused', () => {
    const reject = (source: string, pattern: RegExp) => {
      expect(() => compileChromeTemplate(source, { slot: 'footer' })).toThrow(pattern)
    }
    reject('<footer><a aria-current=page>Hi</a></footer>', /Quote the value of aria-current/)
    reject('<footer><a href="https://{{site.name}}">Hi</a></footer>', /Only a whole \{\{field\}\} or mailto:\{\{field\}\} \/ tel:\{\{field\}\} is allowed in href/)
    reject('<footer class="<script>">Hi</footer>', /The class "<script>" is not valid/)
    reject('<footer onclick="x">Hi</footer>', /The attribute "onclick" is not allowed on footer/)
    reject('<footer><script>no</script></footer>', /The tag "script" is not allowed/)
    reject('<footer>{{#menus.primary}}<a href="{{href}}"{{#active}} onclick="x"{{/active}}>{{label}}</a>{{/menus.primary}}</footer>', /The attribute "onclick" is not allowed on a inside \{\{#active\}\}/)
    expect(() => compileTemplate('<div>{{#a}}{{#b}}{{#c}}{{#d}}x{{/d}}{{/c}}{{/b}}{{/a}}</div>', {
      surface: 'chrome',
      computed: [],
      fields: [{ name: 'a', type: 'list', children: [{ name: 'b', type: 'list', children: [{ name: 'c', type: 'list', children: [{ name: 'd', type: 'list', children: [{ name: 'name', type: 'string' }] }] }] }] }],
    })).toThrow(/Lists can nest 3 levels in a header or footer template/)
    reject('<footer><p>Hi', /Close the <p> tag/)
    reject('<footer><a href="javascript:{{site.name}}">Hi</a></footer>', /mailto:\{\{field\}\} \/ tel:\{\{field\}\}/)
    reject('<footer><a href="MAILTO:{{footer.contact.email}}">Hi</a></footer>', /mailto:\{\{field\}\} \/ tel:\{\{field\}\}/)
    reject('<footer><a href="mailto:{{footer.contact.email}}x">Hi</a></footer>', /mailto:\{\{field\}\} \/ tel:\{\{field\}\}/)
    reject('<footer><a href="mailto: {{footer.contact.email}}">Hi</a></footer>', /mailto:\{\{field\}\} \/ tel:\{\{field\}\}/)
    reject('<footer><a href="data:{{site.name}}">Hi</a></footer>', /mailto:\{\{field\}\} \/ tel:\{\{field\}\}/)
    reject('<footer><a href="vbscript:{{site.name}}">Hi</a></footer>', /mailto:\{\{field\}\} \/ tel:\{\{field\}\}/)
    reject('<footer class="a b c d e f g h i j k l m">Hi</footer>', /at most 12 tokens/)
    reject('<footer class="a\tb">Hi</footer>', /single space/)
    reject('<footer><a{{#menus.links}} href="/"{{/menus.links}}>Hi</a></footer>', /The section menus.links is a list, so it cannot wrap attributes/)
    reject('<footer><a href="/"{{#active}} aria-current="page">Hi</a></footer>', /Close the \{\{#active\}\} attribute section/)
    reject('<footer><a href="mailto:{{page.isHome}}">Hi</a></footer>', /page.isHome is a yes\/no field, not text/)
    reject('<footer><a href="/"{{#page.isHome}} href="/x"{{/page.isHome}}>Hi</a></footer>', /The attribute "href" is repeated/)
    reject('<footer><p{{#page.isHome}} id="home"{{/page.isHome}}>Hi</p></footer>', /The attribute "id" cannot sit inside \{\{#page.isHome\}\}/)
  })

  it('refuses class and attribute breakouts at compile time', () => {
    const reject = (source: string) => expect(() => compileChromeTemplate(source, { slot: 'header' })).toThrow(TemplateRejected)
    reject('<header class="a\\" onclick=\\"alert(1)">Hi</header>')
    reject('<header class="a {{#active}}b\\" onmouseover=\\"x{{/active}}">Hi</header>')
    reject('<header><a href="/"{{#active}} style="x"{{/active}}>Hi</a></header>')
    reject('<header><a href="/"{{#active}} href="javascript:alert(1)"{{/active}}>Hi</a></header>')
    reject('<header><a href="/"{{#active}} aria-current=page{{/active}}>Hi</a></header>')
    expect(() => compileTemplate('<section>{{#a}}{{#b}}x{{/b}}{{/a}}</section>', {
      fields: [{ name: 'a', type: 'list', children: [{ name: 'b', type: 'list', children: [{ name: 'name', type: 'string' }] }] }],
      computed: [],
    })).toThrow(/A list cannot contain another list/)
  })

  it('omits a contact link that could break out or add a header, and escapes a network value', async () => {
    const attack = async (email: string, phone: string) => draw(
      '<footer><a href="mailto:{{footer.contact.email}}">Email</a><a href="tel:{{footer.contact.phone}}">Call</a></footer>',
      shellProps({
        footer: {
          ...shellProps().footer,
          contact: { email, phone, address: '' },
        },
      }),
      'footer',
    )
    const script = await attack('"><script>alert(1)</script>', 'javascript:alert(1)')
    expect(script).not.toContain('<script')
    expect(script).not.toContain('href=')
    expect(script).not.toContain('javascript:')
    const header = await attack('a@b.c?bcc=evil@x.y', '+66 12 345')
    expect(header).not.toContain('?bcc')
    expect(header).not.toContain('bcc=')
    expect(header).toContain('href="tel:+6612345"')
    const encoded = await attack('a@b.c?bcc=evil', '+66 12 345')
    expect(encoded).toContain('href="mailto:a@b.c%3Fbcc=evil"')
    expect(encoded).not.toContain('?bcc')
    const crlf = await attack('a@b.c\r\nBcc: x', '123')
    expect(crlf).not.toContain('Bcc')
    expect(crlf).not.toContain('href="mailto:')
    expect(crlf).toContain('href="tel:123"')

    const social = await draw(
      '<footer>{{#footer.social}}<a data-network="{{network}}" class="social-{{network}}" href="{{url}}">{{label}}</a>{{/footer.social}}</footer>',
      shellProps({
        footer: {
          ...shellProps().footer,
          social: [{ network: '"><img', url: 'https://example.org/a', label: 'Bad' }],
        },
      }),
      'footer',
    )
    expect(social).not.toContain('data-network=""><img')
    expect(social).toContain('data-network="&quot;&gt;&lt;img"')
    expect(social).not.toContain('<img')
  })

  it('keeps 0.4.0 for old header templates and asks for 0.4.1 when the new forms are used', () => {
    const files = (html: string, range = chromeRange) => ({
      'plugin.json': JSON.stringify(chromeManifest({ sitebuilder: range, slot: 'footer' })),
      'header.html': html,
    })
    const gapRange = coreRangeFor('0.4.1')
    const nested = '<footer>{{#menus.extra}}{{#items}}{{#children}}<a href="{{href}}">{{label}}</a>{{/children}}{{/items}}{{/menus.extra}}</footer>'
    const two = '<footer>{{#menus.primary}}{{#children}}<a href="{{href}}">{{label}}</a>{{/children}}{{/menus.primary}}</footer>'
    const mailto = '<footer><a href="mailto:{{footer.contact.email}}">Email</a></footer>'
    const oldTwo = checkPluginFiles(files(two))
    expect(oldTwo.ok).toBe(true)
    const oldGap = checkPluginFiles(files(nested))
    expect(oldGap.ok).toBe(false)
    if (!oldGap.ok) expect(oldGap.issues.some((issue) => issue.path === 'sitebuilder' && issue.message.includes('0.4.1'))).toBe(true)
    expect(checkPluginFiles(files(nested, gapRange)).ok).toBe(true)
    const oldMail = checkPluginFiles(files(mailto))
    expect(oldMail.ok).toBe(false)
    if (!oldMail.ok) expect(oldMail.issues.some((issue) => issue.message.includes('0.4.1'))).toBe(true)
    expect(checkPluginFiles(files(mailto, gapRange)).ok).toBe(true)
    const multi = '<footer class="tth-link tth-parent">Hi</footer>'
    expect(checkPluginFiles(files(multi)).ok).toBe(false)
    expect(checkPluginFiles(files(multi, gapRange)).ok).toBe(true)
  })
})
