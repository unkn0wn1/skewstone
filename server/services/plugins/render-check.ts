// Install-time render check. Compile templates, sanitise CSS, and draw one example block.
import { CssRejected, cssIssueMessage } from '../../../shared/css/sanitize'
import { sanitizeCss } from '../../../shared/css/sanitize'
import { emptyPageDoc } from '../../../shared/page'
import { endpointFieldsOf } from '../../../shared/plugins/endpoint'
import type { PluginBlock, PluginManifest } from '../../../shared/plugins/manifest'
import { compileChromeTemplate } from '../../../shared/plugins/chrome-template'
import { compileObjectSchema } from '../../../shared/plugins/schema-subset'
import { pluginScriptSrc } from '../../../shared/plugins/script-src'
import { compileTemplate, TemplateRejected } from '../../../shared/plugins/template'
import { settingInfo } from '../../../shared/plugins/check'
import { defaultSitePartDoc, type FooterDoc, type HeaderDoc, type MenuDoc } from '../../../shared/site-parts'
import type { SiteRenderContext } from '../render'
import { escapeHtml, renderPageHtml } from '../render'
import type { PluginBlockRuntime, PluginChromeRuntime } from './runtime'

export interface RenderCheckInput {
  manifest: PluginManifest
  files: { path: string; bytes: Buffer }[]
}

export const PLUGIN_RENDER_UNSAFE = 'This plugin cannot be shown safely.'

export type RenderCheckResult =
  | { ok: true; blocks: PluginBlockRuntime[]; chrome?: PluginChromeRuntime }
  | { ok: false; path: string; message: string }

const PAGE_CAP = "This page's plugin CSS is over the limit."

export function judgePluginHtml(html: string, allowedSrcs: readonly string[] = []): { ok: true } | { ok: false; path: '(render)'; message: string } {
  const lower = html.toLowerCase()
  if (lower.split('</style').length - 1 !== 1) return { ok: false, path: '(render)', message: PLUGIN_RENDER_UNSAFE }
  const bodyAt = lower.indexOf('<body')
  let body = bodyAt >= 0 ? html.slice(bodyAt) : html
  for (const src of allowedSrcs) body = body.split(`<script src="${escapeHtml(src)}" defer></script>`).join('')
  if (/<script[\s>/]/i.test(body)) return { ok: false, path: '(render)', message: PLUGIN_RENDER_UNSAFE }
  if (/\son[a-z0-9:-]*\s*=/i.test(body)) return { ok: false, path: '(render)', message: PLUGIN_RENDER_UNSAFE }
  if (/\sstyle\s*=/i.test(body)) return { ok: false, path: '(render)', message: PLUGIN_RENDER_UNSAFE }
  return { ok: true }
}

function decodeUtf8(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

function fileBytes(files: RenderCheckInput['files'], path: string): Buffer | null {
  return files.find((file) => file.path === path)?.bytes ?? null
}

function checkFailure(error: unknown, templatePath: string, cssPath: string | undefined): RenderCheckResult {
  if (error instanceof TemplateRejected) {
    return { ok: false, path: templatePath, message: `Line ${error.line}, column ${error.column}: ${error.message}` }
  }
  if (error instanceof CssRejected) {
    if (error.message === PAGE_CAP || error.message.startsWith('This page CSS is over')) {
      return { ok: false, path: '(render)', message: error.message }
    }
    return { ok: false, path: cssPath ?? '(css)', message: cssIssueMessage(error) }
  }
  return { ok: false, path: '(render)', message: PLUGIN_RENDER_UNSAFE }
}

function compileBlock(manifest: PluginManifest, block: PluginBlock, files: RenderCheckInput['files'], settings: ReturnType<typeof settingInfo>): RenderCheckResult | PluginBlockRuntime {
  const templateBytes = fileBytes(files, block.template)
  if (!templateBytes) return { ok: false, path: block.template, message: 'This file is not in the archive.' }
  const source = decodeUtf8(templateBytes)
  if (source === null) return { ok: false, path: block.template, message: 'This template is not valid.' }
  let css = ''
  if (block.css) {
    const cssBytes = fileBytes(files, block.css)
    if (!cssBytes) return { ok: false, path: block.css, message: 'This file is not in the archive.' }
    const cssText = decodeUtf8(cssBytes)
    if (cssText === null) return { ok: false, path: block.css, message: 'This CSS file is not valid.' }
    try {
      sanitizeCss(cssText, { scope: 'plugin', pluginType: `${manifest.id}/${block.type}`, mode: 'check' })
    } catch (error) {
      return checkFailure(error, block.template, block.css)
    }
    css = cssText
  }
  const compiled = compileObjectSchema(block.props, { path: 'props', mode: 'block' })
  if (!compiled.schema) return { ok: false, path: block.template, message: 'The plugin manifest is not valid.' }
  let render
  try {
    render = compileTemplate(source, { fields: compiled.fields, computed: block.computed, settings: settings.kinds, imageSlots: block.imageSlots })
  } catch (error) {
    return checkFailure(error, block.template, block.css)
  }
  return {
    storedType: `${manifest.id}/${block.type}`,
    pluginId: manifest.id,
    css,
    head: manifest.head,
    csp: { img: manifest.csp.img, frame: manifest.csp.frame, script: manifest.csp.script, connect: manifest.csp.connect, font: manifest.csp.font },
    scripts: manifest.scripts.map((path) => pluginScriptSrc(manifest.id, path)),
    settings: settings.values,
    endpointFields: endpointFieldsOf(manifest.settings),
    computed: block.computed,
    ...(block.imageSlots ? { imageSlots: block.imageSlots } : {}),
    render,
  }
}

function chromeSettings(manifest: PluginManifest) {
  if (!manifest.settings) return []
  return compileObjectSchema(manifest.settings, { path: 'settings', mode: 'settings' }).fields
}

function compileChrome(manifest: PluginManifest, files: RenderCheckInput['files'], settings: ReturnType<typeof settingInfo>): RenderCheckResult | PluginChromeRuntime {
  const chrome = manifest.chrome
  if (!chrome || (manifest.slot !== 'header' && manifest.slot !== 'footer')) {
    return { ok: false, path: 'chrome', message: 'Add a chrome block with a template.' }
  }
  const templateBytes = fileBytes(files, chrome.template)
  if (!templateBytes) return { ok: false, path: chrome.template, message: 'This file is not in the archive.' }
  const source = decodeUtf8(templateBytes)
  if (source === null) return { ok: false, path: chrome.template, message: 'This template is not valid.' }
  let css = ''
  if (chrome.css) {
    const cssBytes = fileBytes(files, chrome.css)
    if (!cssBytes) return { ok: false, path: chrome.css, message: 'This file is not in the archive.' }
    const cssText = decodeUtf8(cssBytes)
    if (cssText === null) return { ok: false, path: chrome.css, message: 'This CSS file is not valid.' }
    try {
      sanitizeCss(cssText, { scope: 'chrome', chromePluginId: manifest.id, mode: 'check' })
    } catch (error) {
      return checkFailure(error, chrome.template, chrome.css)
    }
    css = cssText
  }
  let render
  try {
    render = compileChromeTemplate(source, { slot: manifest.slot, settings: chromeSettings(manifest) })
  } catch (error) {
    return checkFailure(error, chrome.template, chrome.css)
  }
  return {
    pluginId: manifest.id,
    slot: manifest.slot,
    overHero: chrome.overHero === true,
    css,
    head: manifest.head,
    csp: { img: manifest.csp.img, frame: manifest.csp.frame, script: manifest.csp.script, connect: manifest.csp.connect, font: manifest.csp.font },
    scripts: manifest.scripts.map((path) => pluginScriptSrc(manifest.id, path)),
    settings: settings.values,
    render,
  }
}

const SAMPLE_MENU: MenuDoc = {
  schemaVersion: 1,
  items: [
    { id: 'b_home0001', label: 'Home', target: { type: 'url', url: '/' }, highlight: true, children: [] },
    {
      id: 'b_about001',
      label: 'About',
      target: { type: 'url', url: '/about' },
      children: [{ id: 'b_team0001', label: 'Team', target: { type: 'url', url: '/about/team' } }],
    },
  ],
}

function chromeSampleSite(manifest: PluginManifest, chrome: PluginChromeRuntime, settings: ReturnType<typeof settingInfo>): SiteRenderContext {
  const header = defaultSitePartDoc('header') as HeaderDoc
  const footer = defaultSitePartDoc('footer') as FooterDoc
  if (manifest.slot === 'header') header.pluginId = manifest.id
  if (manifest.slot === 'footer') footer.pluginId = manifest.id
  footer.extraMenus = [{ key: 'more', title: 'More' }]
  return {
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
      main: { id: 'sp_main', doc: SAMPLE_MENU },
      more: { id: 'sp_more', doc: { schemaVersion: 1, items: [{ id: 'b_news0001', label: 'News', target: { type: 'url', url: '/news' }, children: [] }] } },
    },
    pagesById: {},
    media: {},
    embeds: {},
    pluginChrome: { [manifest.id]: { ...chrome, settings: settings.values } },
  }
}

function chromeLandmark(html: string, slot: 'header' | 'footer', pluginId: string): boolean {
  const tag = slot === 'header' ? 'header' : 'footer'
  return new RegExp(`<${tag}\\b[^>]*\\bdata-chrome-plugin="${pluginId}"`, 'i').test(html)
}

function minimalSite(pluginBlocks: Record<string, PluginBlockRuntime>): SiteRenderContext {
  return {
    name: 'Plugin check',
    origin: 'https://example.org',
    titlePattern: '{page}',
    allowIndexing: false,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: null,
    footer: null,
    banner: null,
    menus: {},
    pagesById: {},
    media: {},
    embeds: {},
    pluginBlocks,
  }
}

export async function testRenderPlugin(input: RenderCheckInput): Promise<RenderCheckResult> {
  const settings = settingInfo(input.manifest)
  const blocks: PluginBlockRuntime[] = []
  for (const block of input.manifest.blocks) {
    const built = compileBlock(input.manifest, block, input.files, settings)
    if ('ok' in built) return built
    const doc = emptyPageDoc('Plugin check')
    doc.blocks = [{ id: 'b_plugincheck1', type: built.storedType, v: block.v, props: block.example }]
    try {
      const rendered = await renderPageHtml({
        doc,
        pageId: 'pg_plugincheck',
        versionId: 'ver_plugincheck',
        path: '/plugin-check',
        site: minimalSite({ [built.storedType]: built }),
      })
      const allowed = input.manifest.scripts.map((path) => pluginScriptSrc(input.manifest.id, path))
      const verdict = judgePluginHtml(rendered.html, allowed)
      if (!verdict.ok) return verdict
    } catch (error) {
      return checkFailure(error, block.template, block.css)
    }
    blocks.push(built)
  }
  if (input.manifest.chrome) {
    const built = compileChrome(input.manifest, input.files, settings)
    if ('ok' in built) return built
    const doc = emptyPageDoc('Plugin check')
    try {
      const rendered = await renderPageHtml({
        doc,
        pageId: 'pg_plugincheck',
        versionId: 'ver_plugincheck',
        path: '/plugin-check',
        site: chromeSampleSite(input.manifest, built, settings),
      })
      const allowed = [
        ...input.manifest.scripts.map((path) => pluginScriptSrc(input.manifest.id, path)),
        // The shell may add its own deferred files when the header sits over a hero. They are not the plugin's script.
        '/header.js',
        '/search.js',
        '/hero.js',
        '/thermometer.js',
      ]
      const verdict = judgePluginHtml(rendered.html, allowed)
      if (!verdict.ok) return verdict
      if (built.slot !== 'header' && built.slot !== 'footer') return { ok: false, path: 'slot', message: PLUGIN_RENDER_UNSAFE }
      if (!chromeLandmark(rendered.html, built.slot, input.manifest.id)) {
        return { ok: false, path: input.manifest.chrome.template, message: PLUGIN_RENDER_UNSAFE }
      }
    } catch (error) {
      return checkFailure(error, input.manifest.chrome.template, input.manifest.chrome.css)
    }
    return { ok: true, blocks: [], chrome: built }
  }
  return { ok: true, blocks }
}
