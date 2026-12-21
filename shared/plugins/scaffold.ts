// The plugin starter: a minimal, valid plugin package as text files. Pure (no fs), so the CLI
// (create-skewstone-plugin), the agent tools and tests all use the same files. Nothing here signs.
import { breakpointMax } from '../breakpoints'
import { CORE_VERSION, nextCoreMinor } from './semver'

export const SCAFFOLD_CATEGORIES = ['Headers', 'Text', 'Media', 'Lists', 'Calls to action', 'Embeds'] as const
export type ScaffoldCategory = (typeof SCAFFOLD_CATEGORIES)[number]

export const SCAFFOLD_TYPES = ['block', 'header', 'footer'] as const
export type ScaffoldType = (typeof SCAFFOLD_TYPES)[number]

export interface ScaffoldInput {
  /** Package id: a letter, then lowercase letters, numbers or hyphens (2 to 32). */
  id: string
  /** Missing means a section (block) plugin. */
  type?: ScaffoldType
  name?: string
  /** Block type, capitalised (for example Note). */
  block?: string
  label?: string
  category?: ScaffoldCategory
  /** Optional Add-panel heading of the plugin's own (needs core 0.1.1+). */
  heading?: string
  description?: string
}

const ID_RE = /^[a-z][a-z0-9-]{1,31}$/
const BLOCK_RE = /^[A-Z][A-Za-z0-9]{0,39}$/

function isScaffoldType(value: string): value is ScaffoldType {
  return (SCAFFOLD_TYPES as readonly string[]).includes(value)
}

function chromeOnlyProblems(input: ScaffoldInput): string[] {
  const out: string[] = []
  if (input.block !== undefined) out.push('block: only for a block plugin.')
  if (input.label !== undefined) out.push('label: only for a block plugin.')
  if (input.category !== undefined) out.push('category: only for a block plugin.')
  if (input.heading !== undefined) out.push('heading: only for a block plugin.')
  return out
}

export function scaffoldProblems(input: ScaffoldInput): string[] {
  const out: string[] = []
  if (!ID_RE.test(input.id)) out.push('id: use a letter, then lowercase letters, numbers or hyphens (2 to 32).')
  if (input.type !== undefined && !isScaffoldType(input.type)) out.push('type: use block, header or footer.')
  const chrome = input.type === 'header' || input.type === 'footer'
  if (chrome) out.push(...chromeOnlyProblems(input))
  else {
    if (input.block !== undefined && !BLOCK_RE.test(input.block)) out.push('block: start with a capital letter; letters and numbers only.')
    if (input.category !== undefined && !SCAFFOLD_CATEGORIES.includes(input.category)) out.push(`category: use one of ${SCAFFOLD_CATEGORIES.join(', ')}.`)
  }
  if (input.name !== undefined && (input.name.trim().length < 1 || input.name.length > 60)) out.push('name: 1 to 60 characters.')
  if (!chrome && input.label !== undefined && (input.label.trim().length < 1 || input.label.length > 40)) out.push('label: 1 to 40 characters.')
  return out
}

function title(id: string): string {
  return id.split('-').map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w)).join(' ')
}

/** The core range a new package should declare: this core's minor line. */
export function starterCoreRange(core: string = CORE_VERSION): string {
  return `>=${core} <${nextCoreMinor(core)}`
}

const HEADER_SETTINGS = {
  showTagline: { type: 'boolean', default: true },
  sticky: { type: 'boolean', default: false },
}

const FOOTER_SETTINGS = {
  showTrust: { type: 'boolean', default: true },
  trustNote: { type: 'string', max: 80, default: 'Registered charity' },
}

function chromeManifest(id: string, name: string, slot: 'header' | 'footer') {
  return {
    id,
    name,
    version: '0.1.0',
    sitebuilder: starterCoreRange(),
    slot,
    permissions: ['chrome', 'settings'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    chrome: { template: 'chrome.html', css: 'chrome.css' },
    settings: { type: 'object', fields: slot === 'header' ? HEADER_SETTINGS : FOOTER_SETTINGS },
  }
}

function anchor(id: string, cls: string, current: boolean): string {
  const aria = current ? ' aria-current="page"' : ''
  return `<a class="${id}-${cls}" href="{{href}}"${aria}>{{label}}</a>`
}

/** One label: a link when the item has an address, otherwise plain text. */
function linkOrPlain(id: string, linkClass: string): string {
  return `{{#hasHref}}<a class="${id}-${linkClass}" href="{{href}}">{{label}}</a>{{/hasHref}}{{^hasHref}}<span class="${id}-plain">{{label}}</span>{{/hasHref}}`
}

function primaryItems(id: string): string {
  const marked = `{{#hasHref}}{{#active}}${anchor(id, 'mark', true)}{{/active}}{{^active}}${anchor(id, 'mark', false)}{{/active}}{{/hasHref}}{{^hasHref}}<span class="${id}-mark">{{label}}</span>{{/hasHref}}`
  const usual = `{{#hasHref}}{{#active}}${anchor(id, 'on', true)}{{/active}}{{^active}}${anchor(id, 'link', false)}{{/active}}{{/hasHref}}{{^hasHref}}<span class="${id}-plain">{{label}}</span>{{/hasHref}}`
  const children = `{{#children}}{{#href}}<a class="${id}-child" href="{{href}}">{{label}}</a>{{/href}}{{^href}}<span class="${id}-plain">{{label}}</span>{{/href}}{{/children}}`
  return `{{#menus.primary}}
        <li class="${id}-item">
          {{#highlight}}${marked}{{/highlight}}
          {{^highlight}}${usual}{{/highlight}}
          ${children}
        </li>
      {{/menus.primary}}`
}

function headerHtml(id: string): string {
  return `<header class="${id}" data-sticky="{{settings.sticky}}">
  <a class="${id}-home" href="{{site.homeUrl}}">{{site.name}}</a>
  {{#settings.showTagline}}{{#site.tagline}}<p class="${id}-tag">{{site.tagline}}</p>{{/site.tagline}}{{/settings.showTagline}}
  {{#menus.utility}}${linkOrPlain(id, 'util')}{{/menus.utility}}
  <nav class="${id}-nav" aria-label="Primary">
    <ul class="${id}-list">
      ${primaryItems(id)}
    </ul>
  </nav>
  <details class="${id}-menu">
    <summary>Menu</summary>
    <ul class="${id}-list">
      ${primaryItems(id)}
    </ul>
  </details>
  {{#header.cta}}<a class="${id}-cta" href="{{header.cta.href}}">{{header.cta.label}}</a>{{/header.cta}}
</header>
`
}

function footerHtml(id: string): string {
  return `<footer class="${id}">
  <p class="${id}-name">{{site.name}}</p>
  {{#site.tagline}}<p class="${id}-tag">{{site.tagline}}</p>{{/site.tagline}}
  {{#footer.legalText}}<p class="${id}-legal">{{footer.legalText}}</p>{{/footer.legalText}}
  {{#menus.links}}${linkOrPlain(id, 'link')}{{/menus.links}}
  {{#menus.extra}}
    <nav class="${id}-extra">
      <h2>{{title}}</h2>
      {{#items}}${linkOrPlain(id, 'link')}{{/items}}
    </nav>
  {{/menus.extra}}
  {{#menus.legal}}${linkOrPlain(id, 'link')}{{/menus.legal}}
  {{#settings.showTrust}}{{#settings.trustNote}}<p class="${id}-trust">{{settings.trustNote}}</p>{{/settings.trustNote}}{{/settings.showTrust}}
</footer>
`
}

function chromeCss(id: string, slot: 'header' | 'footer'): string {
  const lines = [
    `.${id} {`,
    '  width: min(100% - 2 * var(--space), var(--max));',
    '  margin: 0 auto;',
    '  padding: var(--space) 0;',
    '}',
    `.${id}-tag, .${id}-legal, .${id}-trust { color: var(--muted); margin: 0; }`,
    `.${id}-link, .${id}-cta, .${id}-mark { color: var(--accent); }`,
  ]
  if (slot === 'header') {
    lines.push(
      `.${id} { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space); }`,
      `.${id}[data-sticky=true] { position: sticky; top: 0; }`,
      `.${id}-list { display: flex; gap: var(--space); margin: 0; padding: 0; list-style: none; }`,
      `.${id}-menu { display: none; }`,
      `@media (max-width: ${breakpointMax('md')}px) {`,
      `  .${id}-nav { display: none; }`,
      `  .${id}-menu { display: block; }`,
      `  .${id}-list { display: block; }`,
      '}',
    )
  } else {
    lines.push(`.${id}-extra { margin-top: var(--space); }`, `.${id}-extra h2 { margin: 0 0 0.5rem; }`)
  }
  return `${lines.join('\n')}\n`
}

function chromeReadme(name: string, id: string, slot: 'header' | 'footer'): string {
  const part = slot === 'header' ? 'Header' : 'Footer'
  const reads = slot === 'header'
    ? 'It reads site.name, site.homeUrl and site.tagline, menus.primary (one label each: a highlighted link, a link, or a plain label, and one level of children), menus.utility, and header.cta. Settings: showTagline (on by default) and sticky (off by default). The small-screen menu is a details element, so it works without JavaScript.'
    : 'It reads site.name and site.tagline, menus.links, menus.extra (a title and its items) and menus.legal, and footer.legalText. Settings: showTrust (on by default) and trustNote (default "Registered charity").'
  return `# ${name}\n\nA ${slot} plugin for Skewstone. The site picks it in Site parts, ${part}.\n\n${reads}\n\n- \`plugin.json\`: the manifest. Slot \`${slot}\`.\n- \`chrome.html\`: the template. The root element is one \`<${slot}>\`. Text in \`{{...}}\` is escaped.\n- \`chrome.css\`: scoped to this plugin when a page is drawn. Use the theme variables (\`var(--accent)\`, \`var(--space)\`, \`var(--max)\`, \`var(--muted)\`).\n\nCheck and pack: \`npx create-skewstone-plugin check .\` (add \`--pack ${id}-0.1.0.tar.gz\`).\nInstall it in the builder under Settings, Plugins. It shows as Self-installed. Then choose it under Site parts, ${part}. Official packages are signed separately by the Skewstone maintainers.\n`
}

function chromePlugin(input: ScaffoldInput, slot: 'header' | 'footer'): Record<string, string> {
  const name = input.name?.trim() || title(input.id)
  return {
    'plugin.json': `${JSON.stringify(chromeManifest(input.id, name, slot), null, 2)}\n`,
    'chrome.html': slot === 'header' ? headerHtml(input.id) : footerHtml(input.id),
    'chrome.css': chromeCss(input.id, slot),
    'README.md': chromeReadme(name, input.id, slot),
  }
}

/** Files for a new plugin, keyed by path inside the package. Throws on bad input. */
export function scaffoldPlugin(input: ScaffoldInput): Record<string, string> {
  const problems = scaffoldProblems(input)
  if (problems.length) throw new Error(problems.join(' '))
  if (input.type === 'header' || input.type === 'footer') return chromePlugin(input, input.type)
  const block = input.block ?? 'Note'
  const file = block.toLowerCase()
  const name = input.name?.trim() || title(input.id)
  const label = input.label?.trim() || name
  const article = /^[aeiou]/i.test(label) ? 'An' : 'A'
  const cls = `${input.id}-${file}`
  const manifest = {
    id: input.id,
    name,
    version: '0.1.0',
    sitebuilder: starterCoreRange(),
    permissions: ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    blocks: [
      {
        type: block,
        v: 1,
        label,
        category: input.category ?? 'Text',
        ...(input.heading ? { heading: input.heading } : {}),
        props: {
          type: 'object',
          fields: {
            heading: { type: 'string', max: 80, required: true },
            text: { type: 'string', max: 400, required: true },
          },
        },
        template: `${file}.html`,
        css: `${file}.css`,
        example: { heading: 'A short heading', text: 'One or two sentences that say what this section is for.' },
        agent: { writable: true, describe: input.description?.slice(0, 200) || `${article} ${label.toLowerCase()} section with a heading and a short text.` },
      },
    ],
    head: [],
  }
  return {
    'plugin.json': `${JSON.stringify(manifest, null, 2)}\n`,
    [`${file}.html`]: `<section>\n  <div class="${cls}">\n    <h2>{{heading}}</h2>\n    <p>{{text}}</p>\n  </div>\n</section>\n`,
    [`${file}.css`]: `.${cls} {\n  width: min(100% - 2 * var(--space), var(--max));\n  margin: 0 auto;\n  padding: var(--section-y) 0;\n}\n.${cls} h2 { margin: 0 0 0.5rem; }\n.${cls} p { color: var(--muted); max-width: 40rem; }\n`,
    'README.md': `# ${name}\n\nA Skewstone plugin (declarative: a manifest, a logic-less template and CSS).\n\n- \`plugin.json\`: the manifest. Block type \`${input.id}/${block}\`, category \`${manifest.blocks[0]!.category}\`.\n- \`${file}.html\`: the template. Text in \`{{...}}\` is escaped. No \`style\`, \`href\`, \`src\` or event attributes. \`{{link field}}\` is a button. \`{{textlink field}}\` is a plain link, and it needs sitebuilder 0.3.1. See the plugin guide for presence sections, class bindings and enum defaults.\n- \`${file}.css\`: scoped to this block when a page is drawn. Use the theme variables (\`var(--accent)\`, \`var(--space)\`).\n\nCheck and pack: \`npx create-skewstone-plugin check .\` (add \`--pack ${input.id}-0.1.0.tar.gz\`).\nInstall it in the builder under Settings, Plugins. It shows as Self-installed. Official packages are signed separately by the Skewstone maintainers.\n`,
  }
}
