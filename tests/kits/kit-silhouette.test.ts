import { describe, expect, it } from 'vitest'
import { SITE_KITS } from '../../shared/kits'

const KEYS = ['haven', 'ledger', 'atelier', 'gather'] as const

function homeOf(key: (typeof KEYS)[number]) {
  const home = SITE_KITS[key].content.pages.find((page) => page.path === '/')
  if (!home) throw new Error(`${key} has no home page`)
  return home
}

describe('starter kit silhouettes', () => {
  it('keeps the four home pages and their type from matching', () => {
    const signatures = KEYS.map((key) => {
      const kit = SITE_KITS[key]
      const home = homeOf(key)
      const hero = home.sections.find((section) => section.type === 'Hero')
      const layout = typeof hero?.props.layout === 'string' ? hero.props.layout : 'cover'
      return `${kit.look.header.style}+${layout}+${home.sections.map((section) => section.type).join(',')}`
    })
    expect(new Set(signatures).size).toBe(4)

    const triples = KEYS.map((key) => {
      const shape = SITE_KITS[key].look.brand.shape
      const heading = SITE_KITS[key].look.brand.fonts?.heading ?? ''
      return `${shape?.corners ?? ''}|${shape?.scale ?? ''}|${heading}`
    })
    expect(new Set(triples).size).toBe(4)
  })
})
