import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { sanitizeCss } from '../../shared/css/sanitize'
import { HERO_LAYOUT_CSS, STATS_LAYOUT_CSS, THEME_CSS } from '../../shared/theme-css'
import { themeLayerCss } from '../../shared/themes'
import { sheetIds, stabilizeHtml } from './stabilize-html'

function digest(css: string): string {
  return `'sha256-${createHash('sha256').update(css).digest('base64')}'`
}

describe('kit fixture HTML', () => {
  it('names the sheets in a style block and drops their bytes', () => {
    const html = `<style>${STATS_LAYOUT_CSS}${HERO_LAYOUT_CSS}</style><h1>Hello</h1>`
    const stable = stabilizeHtml(html)
    expect(stable).toContain('<style>/* sheets: hero-layout stats-layout */</style>')
    expect(stable).toContain('<h1>Hello</h1>')
    expect(stable).not.toContain('.stats-open')
    expect(stable).not.toContain('.hero-open')
  })

  it('keeps the base sheet from being read as every later sheet', () => {
    expect(sheetIds(THEME_CSS)).toEqual(['theme'])
    expect(sheetIds(THEME_CSS + STATS_LAYOUT_CSS)).toEqual(['theme', 'stats-layout'])
    expect(sheetIds(STATS_LAYOUT_CSS)).toEqual(['stats-layout'])
  })

  it('names the showcase layer from the sanitised sheet, with or without its :root block', () => {
    const full = sanitizeCss(themeLayerCss('showcase'), { scope: 'site', mode: 'emit' })
    const rest = sanitizeCss(themeLayerCss('showcase', { omitRoot: true }), { scope: 'site', mode: 'emit' })
    expect(sheetIds(full)).toEqual(['theme-showcase'])
    expect(sheetIds(rest)).toEqual(['theme-showcase'])
  })

  it('ignores a stylesheet edit that does not add or remove a sheet', () => {
    const markup = '<h1>Hello</h1>'
    const before = stabilizeHtml(`<style>${STATS_LAYOUT_CSS}</style>${markup}`)
    const extra = stabilizeHtml(`<style>${STATS_LAYOUT_CSS}\n.only-here{color:red}</style>${markup}`)
    expect(extra).toBe(before)
    expect(before).not.toContain('color:red')
  })

  it('still changes when the markup changes', () => {
    const before = stabilizeHtml(`<style>${STATS_LAYOUT_CSS}</style><h1>Hello</h1>`)
    const after = stabilizeHtml(`<style>${STATS_LAYOUT_CSS}</style><h1>Goodbye</h1>`)
    expect(after).not.toBe(before)
    expect(after).toContain('<h1>Goodbye</h1>')
  })

  it('drops a sheet id when that sheet is no longer on the page', () => {
    expect(stabilizeHtml(`<style>${HERO_LAYOUT_CSS}</style>`)).not.toContain('stats-layout')
    expect(stabilizeHtml(`<style>${HERO_LAYOUT_CSS}</style>`)).toContain('hero-layout')
  })

  it('replaces the stylesheet hash and a hashed CSS filename, and leaves a script hash', () => {
    const styleHash = digest(STATS_LAYOUT_CSS)
    const scriptHash = digest('not css')
    const html = `<meta content="script-src ${scriptHash}; style-src ${styleHash}"><link rel="stylesheet" href="/assets/theme.a1b2c3d4e5f6.css"><style>${STATS_LAYOUT_CSS}</style>`
    const stable = stabilizeHtml(html)
    expect(stable).toContain("'sha256-stylesheet'")
    expect(stable).toContain(scriptHash)
    expect(stable).not.toContain(styleHash)
    expect(stable).toContain('/assets/theme.[hash].css')
    expect(stable).not.toContain('a1b2c3d4e5f6')
  })

  it('numbers generated ids from the markup, not from rules inside the style block', () => {
    const html = '<style>[data-sb-css="b_aaaaaaaa"]{color:red}</style><div id="b_bbbbbbbb">'
    const stable = stabilizeHtml(html)
    expect(stable).toContain('id="b_00000001"')
    expect(stable).not.toContain('b_aaaaaaaa')
    expect(stable).not.toContain('b_bbbbbbbb')
  })
})
