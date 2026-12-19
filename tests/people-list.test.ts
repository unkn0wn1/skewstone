import { describe, expect, it } from 'vitest'
import { matchesPersonSearch, siteCountLabel } from '../app/utils/people-list'
import { plainPathTarget, stayOnSiteTarget } from '../app/utils/site-switcher'

describe('people list labels', () => {
  it('counts sites in plain words and matches name or email', () => {
    expect(siteCountLabel(1)).toBe('1 site')
    expect(siteCountLabel(3)).toBe('3 sites')
    expect(matchesPersonSearch({ name: 'Ada Lovelace', email: 'ada@example.org' }, 'love')).toBe(true)
    expect(matchesPersonSearch({ name: 'Ada Lovelace', email: 'ada@example.org' }, 'ADA@')).toBe(true)
    expect(matchesPersonSearch({ name: 'Ada Lovelace', email: 'ada@example.org' }, 'harbour')).toBe(false)
  })
})

describe('person page routes on a multisite address', () => {
  it('keeps Global person pages off the /s/<slug> prefix', () => {
    const sites = [
      { slug: 'riverside', legacy: true },
      { slug: 'harbour', legacy: false },
    ]
    expect(stayOnSiteTarget('harbour', false, '/global/people')).toBeNull()
    expect(stayOnSiteTarget('harbour', false, '/global/people/usr_01K')).toBeNull()
    expect(plainPathTarget('/global/people/usr_01K', false, sites, 'harbour', 'riverside')).toBeNull()
  })
})
