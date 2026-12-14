// The New site picker reads SITE_KITS. list_site_kits is a separate change and is not used here.
import { describe, expect, it } from 'vitest'
import { kitPreviews } from '../app/utils/kit-cards'
import { SITE_KITS } from '../shared/kits'

describe('kit previews', () => {
  it('reads the colours and hosted font of each kit', () => {
    const cards = kitPreviews()
    expect(cards.map((card) => card.key)).toEqual(['riverside', 'lumenvale', 'haven', 'ledger', 'atelier', 'gather'])
    expect(cards[0]).toMatchObject({
      label: SITE_KITS.riverside.label,
      accent: SITE_KITS.riverside.look.brand.tokens.accent,
      font: 'Source Serif 4',
    })
    expect(cards[1]).toMatchObject({
      accent: SITE_KITS.lumenvale.look.brand.tokens.accent,
      font: 'Manrope',
    })
    expect(cards[2]).toMatchObject({
      label: SITE_KITS.haven.label,
      accent: SITE_KITS.haven.look.brand.tokens.accent,
      font: 'Source Serif 4',
    })
    expect(cards[3]).toMatchObject({
      label: SITE_KITS.ledger.label,
      accent: SITE_KITS.ledger.look.brand.tokens.accent,
      font: 'Manrope',
    })
    expect(cards[4]).toMatchObject({
      label: SITE_KITS.atelier.label,
      accent: SITE_KITS.atelier.look.brand.tokens.accent,
      font: 'Fraunces',
    })
    expect(cards[5]).toMatchObject({
      label: SITE_KITS.gather.label,
      accent: SITE_KITS.gather.look.brand.tokens.accent,
      font: 'Space Grotesk',
    })
  })
})
