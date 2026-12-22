import { describe, expect, it } from 'vitest'
import { defaultBrandDoc } from '../shared/brand'
import { DEFAULT_BODY_FONT, DEFAULT_THEME_TOKENS, themeCssFromTokens } from '../shared/theme-css'

const BODY = 'Inter, system-ui, sans-serif'
const HEADING = '"Source Serif 4", Georgia, serif'

function rootVar(css: string, name: string): string {
  const root = css.match(/:root \{[^}]+\}/)?.[0] ?? ''
  const value = root.match(new RegExp(`${name}: ([^;]+);`))?.[1]
  if (!value) throw new Error(`missing ${name}`)
  return value
}

/** What an h1 computes when the theme rules are the ones that set font-family. */
function headingFont(css: string): string {
  const heading = rootVar(css, '--font-heading')
  return heading === 'var(--font-body)' ? rootVar(css, '--font-body') : heading
}

describe('brand font variables', () => {
  it('writes the default stacks, and headings follow the body font', () => {
    const fonts = defaultBrandDoc().fonts
    expect(fonts.body).toBe(DEFAULT_BODY_FONT)
    expect(fonts.heading).toBeNull()
    const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, fonts)
    expect(rootVar(css, '--font-body')).toBe(DEFAULT_BODY_FONT)
    expect(rootVar(css, '--font-heading')).toBe('var(--font-body)')
    expect(css).toContain('body{margin:0;font-family:var(--font-body);')
    expect(css).toContain('.site-title, h1, h2, h3, h4 { font-family:var(--font-heading);}')
    expect(headingFont(css)).toBe(DEFAULT_BODY_FONT)
  })

  it('writes a body-only brand, and an h1 uses the body font', () => {
    const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, { body: BODY, heading: null })
    expect(rootVar(css, '--font-body')).toBe(BODY)
    expect(rootVar(css, '--font-heading')).toBe('var(--font-body)')
    expect(headingFont(css)).toBe(BODY)
  })

  it('writes a body and heading brand, and an h1 uses the heading font', () => {
    const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, { body: BODY, heading: HEADING })
    expect(rootVar(css, '--font-body')).toBe(BODY)
    expect(rootVar(css, '--font-heading')).toBe(HEADING)
    expect(headingFont(css)).toBe(HEADING)
  })
})
