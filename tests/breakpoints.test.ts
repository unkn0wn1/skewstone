import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { preparePluginArchive } from '../server/services/plugins/install'
import { packFiles } from '../server/services/plugins/pack-files'
import { brandContrastChecks, validateBrandDoc } from '../shared/brand'
import { BREAKPOINTS, breakpointMax, cssLengthPx, offScaleBreakpointWarnings } from '../shared/breakpoints'
import { cssCautionWarnings } from '../shared/css/cautions'
import { checkPluginFiles } from '../shared/plugins/check'
import { packSource } from '../shared/plugins/repo'
import { scaffoldPlugin } from '../shared/plugins/scaffold'
import { THEME_CSS } from '../shared/theme-css'
import { themeLayerCss } from '../shared/themes'

const OFF_SCALE = "This uses a 900px screen width. Skewstone's sections change at 480, 700, 1024 and 1200px; using the same widths keeps the header, footer and sections switching together."

describe('breakpoint scale', () => {
  it('names min-widths and pairs each with max-width one pixel less', () => {
    expect(BREAKPOINTS).toEqual({ sm: 480, md: 700, lg: 1024, xl: 1200 })
    expect(breakpointMax('sm')).toBe(479)
    expect(breakpointMax('md')).toBe(699)
    expect(breakpointMax('lg')).toBe(1023)
    expect(breakpointMax('xl')).toBe(1199)
    expect(cssLengthPx(40, 'rem')).toBe(640)
  })

  it('puts every core media query on the scale, with no overlapping max-width', () => {
    const css = THEME_CSS + themeLayerCss('showcase')
    const queries = css.match(/@media[^{]+/g) ?? []
    expect(queries.length).toBeGreaterThan(10)
    for (const query of queries) {
      for (const hit of query.matchAll(/(min|max)-width:\s*(\d+)px/g)) {
        const kind = hit[1]
        const px = Number(hit[2])
        if (kind === 'min') expect([480, 700, 1024, 1200]).toContain(px)
        else expect([479, 699, 1023, 1199]).toContain(px)
      }
    }
    expect(css).not.toMatch(/max-width:\s*700px/)
    expect(css).not.toMatch(/min-width:\s*760px/)
    expect(css).not.toMatch(/max-width:\s*640px/)
    expect(css).not.toMatch(/max-width:\s*800px/)
  })
})

describe('off-scale breakpoint warnings', () => {
  it('warns in plain English and stays quiet on the scale', () => {
    expect(offScaleBreakpointWarnings('@media (max-width: 900px) { .a { color: red } }', 'customCss')).toEqual([
      { path: 'customCss', message: OFF_SCALE },
    ])
    expect(offScaleBreakpointWarnings('@media (min-width: 700px) { .a { color: red } }', 'customCss')).toEqual([])
    expect(offScaleBreakpointWarnings('@media (max-width: 699px) { .a { color: red } }', 'customCss')).toEqual([])
    expect(offScaleBreakpointWarnings('@media (max-width: 40rem) { .a { color: red } }', 'note.css')[0]?.message).toContain('640px')
    expect(offScaleBreakpointWarnings('@media (prefers-reduced-motion: reduce) { .a { color: red } }', 'customCss')).toEqual([])
  })

  it('adds the same warning to site CSS cautions', () => {
    expect(cssCautionWarnings('@media (min-width: 900px) { .hero { color: red } }', 'customCss').map((issue) => issue.message)).toEqual([OFF_SCALE])
    const brand = validateBrandDoc({ schemaVersion: 1, customCss: '@media (max-width: 900px) { a { color: red } }' })
    expect(brand.ok).toBe(true)
    if (!brand.ok) return
    expect(brandContrastChecks(brand.doc).warnings.filter((issue) => issue.path === 'customCss').map((issue) => issue.message)).toEqual([OFF_SCALE])
  })

  it('warns on plugin CSS without failing the check, and the starter header uses the scale', () => {
    const files = scaffoldPlugin({ id: 'acme-header', type: 'header' })
    expect(files['chrome.css']).toContain('@media (max-width: 699px)')
    expect(files['chrome.css']).not.toContain('40rem')
    const checked = checkPluginFiles(files)
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.warnings).toEqual([])

    const off = checkPluginFiles({
      ...scaffoldPlugin({ id: 'acme-note' }),
      'note.css': '@media (min-width: 900px) { .acme-note-note { color: red } }\n',
    })
    expect(off.ok).toBe(true)
    if (!off.ok) return
    expect(off.warnings).toEqual([{ path: 'note.css', message: OFF_SCALE }])
  })

  it('lets an off-scale plugin install and returns the warning', async () => {
    const files = scaffoldPlugin({ id: 'acme-note' })
    files['note.css'] = '@media (min-width: 900px) { .acme-note-note { color: red } }\n'
    const packable = Object.fromEntries(Object.entries(files).filter(([path]) => path !== 'README.md'))
    const prepared = await preparePluginArchive(packFiles(packable), null)
    expect(prepared.warnings).toEqual([{ path: 'note.css', message: OFF_SCALE }])
  })

  it('keeps official plugin CSS on the scale', () => {
    const official = join(dirname(fileURLToPath(import.meta.url)), '../plugins/official')
    for (const id of ['carousel', 'poster', 'match-thermometer', 'gift-tiers']) {
      const packed = packSource(join(official, id))
      const checked = checkPluginFiles(new Map(packed.files.map((file) => [file.path, file.bytes])))
      expect(checked.ok, id).toBe(true)
      if (!checked.ok) continue
      expect(checked.warnings, id).toEqual([])
    }
  })
})
