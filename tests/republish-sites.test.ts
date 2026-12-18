import { describe, expect, it } from 'vitest'
import { installPathsFromEnv, parseRepublishArgs, selectOneSite, selectRepublishSites, type SiteChoice } from '../scripts/republish-sites'

const harbour: SiteChoice = { id: 'site_harbour1', slug: 'harbour', status: 'active' }
const mill: SiteChoice = { id: 'site_mill0001', slug: 'mill', status: 'active' }
const closed: SiteChoice = { id: 'site_closed01', slug: 'closed', status: 'archived' }
const sites = [harbour, mill, closed]

describe('parseRepublishArgs', () => {
  it('takes a slug or id, or --all', () => {
    expect(parseRepublishArgs(['harbour'])).toEqual({ help: false, all: false, site: 'harbour' })
    expect(parseRepublishArgs(['--all'])).toEqual({ help: false, all: true, site: null })
    expect(parseRepublishArgs(['--', '--all'])).toEqual({ help: false, all: true, site: null })
    expect(parseRepublishArgs(['--help']).help).toBe(true)
  })

  it('refuses a missing site, two sites, or a site together with --all', () => {
    expect(() => parseRepublishArgs([])).toThrow(/slug or id, or --all/)
    expect(() => parseRepublishArgs(['harbour', 'mill'])).toThrow(/one site/)
    expect(() => parseRepublishArgs(['--all', 'harbour'])).toThrow(/not both/)
    expect(() => parseRepublishArgs(['--force'])).toThrow(/Unknown option/)
  })
})

describe('selectRepublishSites', () => {
  it('returns every active site for --all, and skips one that is not active', () => {
    expect(selectRepublishSites(sites, { all: true, site: null })).toEqual([harbour, mill])
  })

  it('matches a slug ignoring case, or an id exactly', () => {
    expect(selectRepublishSites(sites, { all: false, site: 'Harbour' })).toEqual([harbour])
    expect(selectRepublishSites(sites, { all: false, site: 'site_mill0001' })).toEqual([mill])
  })

  it('names the active sites when the argument matches nothing', () => {
    expect(() => selectRepublishSites(sites, { all: false, site: 'pond' })).toThrow(/No site "pond". Active sites: harbour \(site_harbour1\), mill \(site_mill0001\)/)
  })

  it('refuses a site that is not active', () => {
    expect(() => selectRepublishSites(sites, { all: false, site: 'closed' })).toThrow(/not active/)
    expect(() => selectRepublishSites([], { all: true, site: null })).toThrow(/No active site/)
  })
})

describe('selectOneSite', () => {
  it('uses the only active site when no argument is given', () => {
    expect(selectOneSite([harbour, closed], null)).toEqual(harbour)
  })

  it('asks for --site when several sites are active', () => {
    expect(() => selectOneSite(sites, null)).toThrow(/--site/)
    expect(selectOneSite(sites, 'mill')).toEqual(mill)
  })
})

describe('installPathsFromEnv', () => {
  it('treats SITEBUILDER_DB_PATH as the data directory and the pre-move file', () => {
    expect(installPathsFromEnv({ SITEBUILDER_DB_PATH: '/var/lib/sitebuilder/data/sitebuilder.db' })).toEqual({
      legacyDb: '/var/lib/sitebuilder/data/sitebuilder.db',
      dataRoot: '/var/lib/sitebuilder/data',
      installPath: '/var/lib/sitebuilder/data/install.db',
    })
  })

  it('lets the data root and install.db be set on their own', () => {
    expect(installPathsFromEnv({
      SITEBUILDER_DB_PATH: '/data/sitebuilder.db',
      SITEBUILDER_SITES_DATA_ROOT: '/sites',
      SITEBUILDER_INSTALL_DB: '/etc/install.db',
    })).toEqual({ legacyDb: '/data/sitebuilder.db', dataRoot: '/sites', installPath: '/etc/install.db' })
  })

  it('uses .data when the hinted path is memory', () => {
    expect(installPathsFromEnv({ SITEBUILDER_DB_PATH: ':memory:' })).toEqual({
      legacyDb: '.data/sitebuilder.db',
      dataRoot: '.data',
      installPath: '.data/install.db',
    })
  })
})
