// Outer class per layout. Shared: CardGrid cards/plain/overlay/rows; Gallery grid/mosaic/columns; FAQ accordion/columns; Testimonials cards/feature/strip; Team grid/list/names; Pricing plans/list. Hero, Stats, CallToAction and Timeline already differ.
import { describe, expect, it } from 'vitest'
import { CallToAction, CardGrid, FAQ, Gallery, Hero, Pricing, Stats, Team, Testimonials, Timeline } from '../shared/blocks/library'
import { emptyPageDoc } from '../shared/page'
import { CARD_LAYOUTS, CTA_LAYOUTS, FAQ_LAYOUTS, GALLERY_LAYOUTS, HERO_LAYOUTS, PRICING_LAYOUTS, STATS_LAYOUTS, TEAM_LAYOUTS, TESTIMONIAL_LAYOUTS, TIMELINE_LAYOUTS } from '../shared/theme-css'
import { renderPageHtml } from '../server/services/render'
import { SECTION_CASES, SECTION_RENDER } from './fixtures/sections-default/cases'

const site = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!.site

const families = [
  { type: 'Hero', block: Hero, layouts: HERO_LAYOUTS },
  { type: 'CardGrid', block: CardGrid, layouts: CARD_LAYOUTS },
  { type: 'Stats', block: Stats, layouts: STATS_LAYOUTS },
  { type: 'CallToAction', block: CallToAction, layouts: CTA_LAYOUTS },
  { type: 'Gallery', block: Gallery, layouts: GALLERY_LAYOUTS },
  { type: 'FAQ', block: FAQ, layouts: FAQ_LAYOUTS },
  { type: 'Testimonials', block: Testimonials, layouts: TESTIMONIAL_LAYOUTS },
  { type: 'Team', block: Team, layouts: TEAM_LAYOUTS },
  { type: 'Timeline', block: Timeline, layouts: TIMELINE_LAYOUTS },
  { type: 'Pricing', block: Pricing, layouts: PRICING_LAYOUTS },
] as const

function outerClass(html: string): string {
  const main = html.slice(html.indexOf('<main'))
  const match = main.match(/<section\b[^>]*\bclass="([^"]*)"/)
  if (!match) throw new Error('no section')
  return match[1]!
}

describe('layout silhouette', () => {
  it('gives every layout value a different outer class', async () => {
    const shared: string[] = []
    for (const family of families) {
      const seen = new Map<string, string>()
      for (const layout of family.layouts) {
        const doc = emptyPageDoc('Layout')
        doc.blocks = [{ id: 'b_layout', type: family.type, v: family.block.version, props: { ...family.block.sample as Record<string, unknown>, layout } }]
        const rendered = await renderPageHtml({ ...SECTION_RENDER, doc, site })
        const classes = outerClass(rendered.html)
        const previous = seen.get(classes)
        if (previous) shared.push(`${family.type} ${previous} and ${layout} both "${classes}"`)
        else seen.set(classes, layout)
      }
    }
    expect(shared, shared.join('\n')).toEqual([])
  })
})
