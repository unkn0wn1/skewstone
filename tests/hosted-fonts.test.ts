// Hosted fonts (shared/fonts.ts): a brand can turn on up to three self-hosted families; nothing loads from a third party.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HOSTED_FONT_DATA } from '../server/services/fonts-data'
import { brandContrastChecks, defaultBrandDoc, validateBrandDoc } from '../shared/brand'
import { HOSTED_FONTS, HOSTED_FONT_KEYS, HOSTED_FONT_LIMIT, hostedFontFaceCss, hostedFontFiles } from '../shared/fonts'
import { DEFAULT_THEME_TOKENS, themeCssFromTokens } from '../shared/theme-css'
import { formatMoney, groupThousands } from '../shared/amounts'

const NEW_FONT_BYTES: Record<string, number> = {
  'fraunces-latin-400-normal.woff2': 17968,
  'fraunces-latin-700-normal.woff2': 18256,
  'manrope-latin-400-normal.woff2': 14404,
  'manrope-latin-700-normal.woff2': 14456,
  'space-grotesk-latin-400-normal.woff2': 13388,
  'space-grotesk-latin-700-normal.woff2': 12840,
}

describe('hosted fonts', () => {
  it('ships every listed file, as WOFF2, with its licence', () => {
    for (const key of HOSTED_FONT_KEYS) {
      const licence = readFileSync(new URL(`../assets/fonts/${key}-OFL.txt`, import.meta.url), 'utf8')
      expect(licence, key).toMatch(/SIL Open Font License, Version 1\.1/)
      for (const file of hostedFontFiles([key])) {
        const bytes = Buffer.from(HOSTED_FONT_DATA[file] ?? '', 'base64')
        const disk = readFileSync(new URL(`../assets/fonts/${file}`, import.meta.url))
        expect(bytes.subarray(0, 4).toString('latin1'), file).toBe('wOF2')
        expect(bytes.equals(disk), file).toBe(true)
        if (file in NEW_FONT_BYTES) expect(bytes.length, file).toBe(NEW_FONT_BYTES[file])
      }
    }
  })

  it('accepts every hosted family and warns when more than two are on', () => {
    const base = defaultBrandDoc()
    const ok = validateBrandDoc({ ...base, fonts: { body: HOSTED_FONTS.inter.stack, heading: HOSTED_FONTS['source-serif-4'].stack, hosted: ['inter', 'source-serif-4'] } })
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(brandContrastChecks(ok.doc).warnings.filter((issue) => issue.path === 'fonts.hosted')).toEqual([])
    const three = validateBrandDoc({ ...base, fonts: { ...base.fonts, hosted: ['inter', 'source-serif-4', 'atkinson-hyperlegible'] } })
    expect(three.ok).toBe(true)
    if (three.ok) {
      const warnings = brandContrastChecks(three.doc).warnings.filter((issue) => issue.path === 'fonts.hosted')
      expect(warnings.map((issue) => issue.message)).toEqual(['This site loads 3 hosted fonts. More than 2 slows the first page.'])
    }
    const pair = validateBrandDoc({ ...base, fonts: { body: HOSTED_FONTS.manrope.stack, heading: HOSTED_FONTS.fraunces.stack, hosted: ['manrope', 'fraunces'] } })
    expect(pair.ok).toBe(true)
    if (pair.ok) expect(brandContrastChecks(pair.doc).warnings.filter((issue) => issue.path === 'fonts.hosted')).toEqual([])
    const four = validateBrandDoc({ ...base, fonts: { ...base.fonts, hosted: ['inter', 'source-serif-4', 'atkinson-hyperlegible', 'fraunces'] } })
    expect(four.ok).toBe(false)
    if (!four.ok) expect(four.issues.map((issue) => issue.message).join(' ')).toMatch(/at most 3/)
    expect(HOSTED_FONT_LIMIT).toBe(3)
    const unknown = validateBrandDoc({ ...base, fonts: { ...base.fonts, hosted: ['comic-sans'] } })
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.issues.map((issue) => issue.message).join(' ')).toMatch(/fraunces/)
    // Leaving it out is the same as before: no font files, no @font-face.
    expect(defaultBrandDoc().fonts.hosted).toBeUndefined()
    expect(brandContrastChecks(defaultBrandDoc()).warnings.filter((issue) => issue.path === 'fonts.hosted')).toEqual([])
  })

  it('adds same-origin @font-face rules with font-display swap, and nothing when none are chosen', () => {
    const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, { body: HOSTED_FONTS.inter.stack, heading: null, hosted: ['inter'] })
    expect(css).toContain('@font-face{font-family:"Inter"')
    expect(css).toContain('src:url("/fonts/inter-latin-400-normal.woff2") format("woff2")')
    expect(css).toContain('font-display:swap')
    expect(css).not.toMatch(/https?:\/\//)
    expect(hostedFontFaceCss(undefined)).toBe('')
    expect(hostedFontFaceCss([])).toBe('')
    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS, { body: 'system-ui', heading: null })).not.toContain('@font-face')
    const chosen = hostedFontFaceCss(['fraunces', 'space-grotesk'])
    expect(chosen).toContain('@font-face{font-family:"Fraunces"')
    expect(chosen).toContain('src:url("/fonts/fraunces-latin-400-normal.woff2") format("woff2")')
    expect(chosen).toContain('src:url("/fonts/fraunces-latin-700-normal.woff2") format("woff2")')
    expect(chosen).toContain('@font-face{font-family:"Space Grotesk"')
    expect(chosen).toContain('src:url("/fonts/space-grotesk-latin-700-normal.woff2") format("woff2")')
    expect(chosen).toContain('font-display:swap')
    expect(chosen).not.toContain('Manrope')
    expect(chosen).not.toContain('Inter')
    const manrope = themeCssFromTokens(DEFAULT_THEME_TOKENS, { body: HOSTED_FONTS.manrope.stack, heading: null, hosted: ['manrope'] })
    expect(manrope).toContain('@font-face{font-family:"Manrope"')
    expect(manrope).toContain('src:url("/fonts/manrope-latin-400-normal.woff2") format("woff2")')
    expect(manrope).not.toContain('Fraunces')
  })
})

describe('money', () => {
  it('groups plain thousands and leaves everything else alone', () => {
    expect(groupThousands('3200')).toBe('3,200')
    expect(groupThousands('1250000')).toBe('1,250,000')
    expect(groupThousands('12500.50')).toBe('12,500.50')
    expect(groupThousands('950')).toBe('950')
    expect(groupThousands('87,400')).toBe('87,400')
    expect(groupThousands('TBC')).toBe('TBC')
    expect(formatMoney('£', '3200')).toBe('£3,200')
    expect(formatMoney('£', '£3200')).toBe('£3200')
  })
})
