import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useTrackingSettings } from '../app/composables/useTrackingSettings'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function settings(tracking: Record<string, unknown> = {}, rebuilding?: boolean) {
  return { settings: { tracking }, rebuilding }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useTrackingSettings', () => {
  it('loads stored tracking over the defaults', async () => {
    apiMock.mockResolvedValueOnce(settings({
      ga4: 'G-ABC123XYZ',
      gtm: 'GTM-ABC1234',
      plausible: 'example.org',
      cookiebot: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      cloudflareWebAnalytics: true,
      consent: 'none',
      tagsBeforeConsent: true,
      bannerText: 'We use cookies.',
      scripts: [
        { preset: 'matomo', baseUrl: 'https://matomo.example.org', siteId: '1' },
        { preset: 'umami', baseUrl: 'https://umami.example.org', websiteId: '94db1cb1-74f4-4a40-ad6c-962362670409' },
        { preset: 'fathom', siteId: 'ABCDEFG' },
        { src: 'https://example.org/badge.js', consent: 'necessary' },
        { src: 'https://example.org/a.js', consent: 'marketing' },
      ],
    }))
    const screen = useTrackingSettings()
    expect(screen.loading.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.ga4.value).toBe('G-ABC123XYZ')
    expect(screen.gtm.value).toBe('GTM-ABC1234')
    expect(screen.plausible.value).toBe('example.org')
    expect(screen.cookiebot.value).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')
    expect(screen.cloudflareWebAnalytics.value).toBe(true)
    expect(screen.matomoUrl.value).toBe('https://matomo.example.org')
    expect(screen.matomoSiteId.value).toBe('1')
    expect(screen.umamiUrl.value).toBe('https://umami.example.org')
    expect(screen.umamiWebsiteId.value).toBe('94db1cb1-74f4-4a40-ad6c-962362670409')
    expect(screen.fathomSiteId.value).toBe('ABCDEFG')
    expect(screen.consent.value).toBe('none')
    expect(screen.tagsBeforeConsent.value).toBe(true)
    expect(screen.bannerText.value).toBe('We use cookies.')
    expect(screen.scriptsText.value).toBe('https://example.org/badge.js necessary\nhttps://example.org/a.js marketing')
  })

  it('fills defaults when fields, presets or extra scripts are missing', async () => {
    apiMock.mockResolvedValueOnce(settings())
    const missing = useTrackingSettings()
    await missing.load()
    expect(missing.ga4.value).toBe('')
    expect(missing.gtm.value).toBe('')
    expect(missing.plausible.value).toBe('')
    expect(missing.cookiebot.value).toBe('')
    expect(missing.cloudflareWebAnalytics.value).toBe(false)
    expect(missing.matomoUrl.value).toBe('')
    expect(missing.matomoSiteId.value).toBe('')
    expect(missing.umamiUrl.value).toBe('')
    expect(missing.umamiWebsiteId.value).toBe('')
    expect(missing.fathomSiteId.value).toBe('')
    expect(missing.consent.value).toBe('banner')
    expect(missing.tagsBeforeConsent.value).toBe(false)
    expect(missing.bannerText.value).toBe('')
    expect(missing.scriptsText.value).toBe('')
    expect(missing.error.value).toBe('')
    expect(missing.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce(settings({
      ga4: null,
      gtm: null,
      plausible: null,
      cookiebot: null,
      bannerText: null,
      scripts: [{ preset: 'fathom', siteId: 'ABCDEFG' }, { src: 'https://example.org/badge.js', consent: 'necessary' }],
    }))
    const partial = useTrackingSettings()
    await partial.load()
    expect(partial.ga4.value).toBe('')
    expect(partial.bannerText.value).toBe('')
    expect(partial.cloudflareWebAnalytics.value).toBe(false)
    expect(partial.consent.value).toBe('banner')
    expect(partial.matomoUrl.value).toBe('')
    expect(partial.matomoSiteId.value).toBe('')
    expect(partial.umamiUrl.value).toBe('')
    expect(partial.umamiWebsiteId.value).toBe('')
    expect(partial.fathomSiteId.value).toBe('ABCDEFG')
    expect(partial.scriptsText.value).toBe('https://example.org/badge.js necessary')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce(settings({ ga4: 'G-ABC123XYZ', gtm: 'GTM-ABC1234', consent: 'none', scripts: [{ preset: 'fathom', siteId: 'ABCDEFG' }] }))
    const screen = useTrackingSettings()
    await screen.load()
    screen.saved.value = 'Saved.'

    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    await screen.load()
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.loading.value).toBe(false)
    expect(screen.ga4.value).toBe('G-ABC123XYZ')
    expect(screen.gtm.value).toBe('GTM-ABC1234')
    expect(screen.consent.value).toBe('none')
    expect(screen.fathomSiteId.value).toBe('ABCDEFG')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load settings.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.loading.value).toBe(false)
    expect(screen.ga4.value).toBe('G-ABC123XYZ')
  })

  it('patches trimmed ids, origins without a trailing slash, presets and parsed scripts', async () => {
    const screen = useTrackingSettings()
    screen.ga4.value = '  G-ABC123XYZ  '
    screen.gtm.value = ' GTM-ABC1234 '
    screen.plausible.value = ' example.org '
    screen.cookiebot.value = '  aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee  '
    screen.cloudflareWebAnalytics.value = true
    screen.matomoUrl.value = ' https://matomo.example.org/ '
    screen.matomoSiteId.value = ' 3 '
    screen.umamiUrl.value = 'https://umami.example.org/'
    screen.umamiWebsiteId.value = ' 94db1cb1-74f4-4a40-ad6c-962362670409 '
    screen.fathomSiteId.value = ' ABCDEFG '
    screen.consent.value = 'none'
    screen.tagsBeforeConsent.value = true
    screen.bannerText.value = '  We use cookies.  '
    screen.scriptsText.value = ' https://example.org/badge.js necessary \n\nhttps://example.org/a.js\n  https://example.org/b.js marketing \nhttps://example.org/c.js unknown'
    screen.error.value = 'old'
    screen.saved.value = 'old'
    apiMock.mockResolvedValueOnce(settings({}, false))
    await screen.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        tracking: {
          ga4: 'G-ABC123XYZ',
          gtm: 'GTM-ABC1234',
          plausible: 'example.org',
          cookiebot: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
          cloudflareWebAnalytics: true,
          consent: 'none',
          tagsBeforeConsent: true,
          bannerText: 'We use cookies.',
          scripts: [
            { preset: 'matomo', baseUrl: 'https://matomo.example.org', siteId: '3' },
            { preset: 'umami', baseUrl: 'https://umami.example.org', websiteId: '94db1cb1-74f4-4a40-ad6c-962362670409' },
            { preset: 'fathom', siteId: 'ABCDEFG' },
            { src: 'https://example.org/badge.js', consent: 'necessary' },
            { src: 'https://example.org/a.js', consent: 'analytics' },
            { src: 'https://example.org/b.js', consent: 'marketing' },
            { src: 'https://example.org/c.js', consent: 'analytics' },
          ],
        },
      },
    })
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.ga4.value).toBe('  G-ABC123XYZ  ')

    screen.ga4.value = '   '
    screen.gtm.value = ''
    screen.plausible.value = ' '
    screen.cookiebot.value = ''
    screen.cloudflareWebAnalytics.value = false
    screen.matomoUrl.value = ''
    screen.matomoSiteId.value = ' 1 '
    screen.umamiUrl.value = '   '
    screen.umamiWebsiteId.value = '94db1cb1-74f4-4a40-ad6c-962362670409'
    screen.fathomSiteId.value = ' '
    screen.consent.value = 'banner'
    screen.tagsBeforeConsent.value = false
    screen.bannerText.value = '   '
    screen.scriptsText.value = '  \n  '
    apiMock.mockResolvedValueOnce(settings({}, true))
    await screen.save()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings', {
      method: 'PATCH',
      body: {
        tracking: {
          ga4: null,
          gtm: null,
          plausible: null,
          cookiebot: null,
          cloudflareWebAnalytics: false,
          consent: 'banner',
          tagsBeforeConsent: false,
          bannerText: null,
          scripts: [
            { preset: 'matomo', baseUrl: '', siteId: '1' },
            { preset: 'umami', baseUrl: '', websiteId: '94db1cb1-74f4-4a40-ad6c-962362670409' },
          ],
        },
      },
    })
    expect(screen.saved.value).toBe('Saved. Updating the live site now.')
    expect(screen.saving.value).toBe(false)
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useTrackingSettings()
    screen.ga4.value = 'G-ABC123XYZ'
    screen.fathomSiteId.value = 'ABCDEFG'
    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That Matomo address is not https.'))
    await screen.save()
    expect(screen.error.value).toBe('That Matomo address is not https.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.ga4.value).toBe('G-ABC123XYZ')
    expect(screen.fathomSiteId.value).toBe('ABCDEFG')
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save()
    expect(screen.error.value).toBe('Could not save settings.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.ga4.value).toBe('G-ABC123XYZ')
  })
})
