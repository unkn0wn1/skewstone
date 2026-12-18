import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultRobotsTxt } from '#shared/robots'
import { api, ApiError } from '../app/utils/api'
import { useSeoSettings, type RedirectItem } from '../app/composables/useSeoSettings'

vi.mock('../app/utils/api', () => {
  class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
      message: string,
      readonly details: Record<string, unknown> = {},
    ) {
      super(message)
      this.name = 'ApiError'
    }
  }
  return { api: vi.fn(), ApiError }
})

const requests = vi.mocked(api)

function settings(seo: { allowIndexing?: boolean; defaultSocialImage?: string | null; robotsTxt?: string | null } = {}, extra: { primaryDomain?: string | null; rebuilding?: boolean } = {}) {
  return {
    primaryDomain: extra.primaryDomain ?? null,
    rebuilding: extra.rebuilding,
    settings: {
      seo: {
        allowIndexing: seo.allowIndexing ?? true,
        defaultSocialImage: seo.defaultSocialImage ?? null,
        robotsTxt: seo.robotsTxt === undefined ? null : seo.robotsTxt,
      },
      search: { enabled: false },
    },
  }
}

function redirect(id: string, over: Partial<RedirectItem> = {}): RedirectItem {
  return { id, fromPath: `/${id}`, toPath: '/home', statusCode: 301, source: 'manual', ...over }
}

describe('useSeoSettings', () => {
  beforeEach(() => {
    requests.mockReset()
    vi.stubGlobal('confirm', () => true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads settings, fills the default robots.txt from the domain, then the redirect list', async () => {
    const rows = [redirect('a', { source: 'slug_change' })]
    requests.mockResolvedValueOnce(settings({ allowIndexing: false, defaultSocialImage: 'img-1' }, { primaryDomain: 'docs.example' }))
    requests.mockResolvedValueOnce({ items: rows })

    const screen = useSeoSettings()
    expect(screen.loading.value).toBe(true)
    await screen.load()

    expect(requests).toHaveBeenNthCalledWith(1, '/settings')
    expect(requests).toHaveBeenNthCalledWith(2, '/redirects')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.allowIndexing.value).toBe(false)
    expect(screen.defaultSocialImage.value).toBe('img-1')
    expect(screen.robotsTxt.value).toBe(defaultRobotsTxt('https://docs.example'))
    expect(screen.robotsError.value).toBe('')
    expect(screen.redirects.value).toEqual(rows)
  })

  it('keeps a stored robots.txt, including an empty one', async () => {
    requests.mockResolvedValueOnce(settings({ robotsTxt: 'User-agent: *\nDisallow: /secret\n' }, { primaryDomain: 'docs.example' }))
    requests.mockResolvedValueOnce({ items: [] })
    const stored = useSeoSettings()
    await stored.load()
    expect(stored.robotsTxt.value).toBe('User-agent: *\nDisallow: /secret\n')

    requests.mockResolvedValueOnce(settings({ robotsTxt: '' }))
    requests.mockResolvedValueOnce({ items: [] })
    const empty = useSeoSettings()
    await empty.load()
    expect(empty.robotsTxt.value).toBe('')
  })

  it('reports a load failure, and keeps settings already applied when the redirect list fails', async () => {
    requests.mockRejectedValueOnce(new Error('offline'))
    const failed = useSeoSettings()
    await failed.load()
    expect(failed.loading.value).toBe(false)
    expect(failed.error.value).toBe('Could not load settings.')
    expect(requests).toHaveBeenCalledTimes(1)

    requests.mockReset()
    requests.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    const denied = useSeoSettings()
    await denied.load()
    expect(denied.error.value).toBe('Sign in again.')

    requests.mockReset()
    requests.mockResolvedValueOnce(settings({ allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' }))
    requests.mockRejectedValueOnce(new ApiError(500, 'internal', 'Redirects are down.'))
    const partial = useSeoSettings()
    partial.error.value = 'old'
    await partial.load()
    expect(partial.allowIndexing.value).toBe(false)
    expect(partial.robotsTxt.value).toBe('User-agent: *\nDisallow: /\n')
    expect(partial.redirects.value).toEqual([])
    expect(partial.error.value).toBe('Redirects are down.')
    expect(partial.loading.value).toBe(false)
  })

  it('saves indexing, the social image and robots.txt, and says when the live site is updating', async () => {
    const screen = useSeoSettings()
    screen.allowIndexing.value = false
    screen.defaultSocialImage.value = null
    screen.robotsTxt.value = '   '
    requests.mockResolvedValueOnce(settings({}, { rebuilding: true }))
    await screen.saveSeo()
    expect(requests).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: { seo: { allowIndexing: false, defaultSocialImage: null, robotsTxt: null }, search: { enabled: false } },
    })
    expect(screen.saved.value).toBe('Saved. Updating the live site now.')
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')

    requests.mockReset()
    screen.allowIndexing.value = true
    screen.defaultSocialImage.value = 'img-9'
    screen.robotsTxt.value = defaultRobotsTxt()
    requests.mockResolvedValueOnce(settings())
    await screen.saveSeo()
    expect(requests).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: { seo: { allowIndexing: true, defaultSocialImage: 'img-9', robotsTxt: null }, search: { enabled: false } },
    })
    expect(screen.saved.value).toBe('Saved.')
  })

  it('sends sanitized robots.txt and does not save an invalid file', async () => {
    const screen = useSeoSettings()
    screen.allowIndexing.value = true
    screen.defaultSocialImage.value = 'img-2'
    screen.robotsTxt.value = 'user-agent: *\ndisallow: /drafts\n'
    requests.mockResolvedValueOnce(settings())
    await screen.saveSeo()
    expect(requests).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        seo: {
          allowIndexing: true,
          defaultSocialImage: 'img-2',
          robotsTxt: 'User-agent: *\nDisallow: /drafts\n',
        },
        search: { enabled: false },
      },
    })
    expect(screen.robotsError.value).toBe('')

    requests.mockReset()
    screen.saved.value = 'Saved.'
    screen.robotsTxt.value = 'hello'
    await screen.saveSeo()
    expect(requests).not.toHaveBeenCalled()
    expect(screen.robotsError.value).toBe('Each line needs a directive, for example "Disallow: /drafts".')
    expect(screen.saved.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
  })

  it('reports a save failure from the API or a generic fallback', async () => {
    const screen = useSeoSettings()
    screen.robotsTxt.value = ''
    requests.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'The demo cannot change indexing.'))
    await screen.saveSeo()
    expect(screen.error.value).toBe('The demo cannot change indexing.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)

    requests.mockRejectedValueOnce(new Error('offline'))
    await screen.saveSeo()
    expect(screen.error.value).toBe('Could not save settings.')
  })

  it('adds a redirect with the trimmed body, then reloads the list and clears the form', async () => {
    const screen = useSeoSettings()
    screen.fromPath.value = ' /old '
    screen.toPath.value = ' https://example.com/new '
    screen.statusCode.value = '302'
    const rows = [redirect('r1', { fromPath: '/old', toPath: 'https://example.com/new', statusCode: 302 })]
    requests.mockResolvedValueOnce(undefined)
    requests.mockResolvedValueOnce({ items: rows })
    await screen.addRedirect()

    expect(requests).toHaveBeenNthCalledWith(1, '/redirects', {
      method: 'POST',
      body: { fromPath: '/old', toPath: 'https://example.com/new', statusCode: 302 },
    })
    expect(requests).toHaveBeenNthCalledWith(2, '/redirects')
    expect(screen.redirects.value).toEqual(rows)
    expect(screen.fromPath.value).toBe('')
    expect(screen.toPath.value).toBe('')
    expect(screen.statusCode.value).toBe('301')
    expect(screen.adding.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('does not add a redirect when either path is blank', async () => {
    const screen = useSeoSettings()
    screen.fromPath.value = '  '
    screen.toPath.value = '/new'
    await screen.addRedirect()
    screen.fromPath.value = '/old'
    screen.toPath.value = ' '
    await screen.addRedirect()
    expect(requests).not.toHaveBeenCalled()
    expect(screen.adding.value).toBe(false)
  })

  it('keeps the typed paths when adding a redirect fails', async () => {
    const screen = useSeoSettings()
    screen.fromPath.value = '/old'
    screen.toPath.value = '/new'
    screen.statusCode.value = '302'
    requests.mockRejectedValueOnce(new ApiError(400, 'validation_failed', 'That path already redirects.'))
    await screen.addRedirect()
    expect(screen.error.value).toBe('That path already redirects.')
    expect(screen.fromPath.value).toBe('/old')
    expect(screen.toPath.value).toBe('/new')
    expect(screen.statusCode.value).toBe('302')
    expect(screen.adding.value).toBe(false)
  })

  it('clears the form before reloading, so a failed reload still reports the add error', async () => {
    const screen = useSeoSettings()
    screen.fromPath.value = '/old'
    screen.toPath.value = '/new'
    requests.mockResolvedValueOnce(undefined)
    requests.mockRejectedValueOnce(new Error('offline'))
    await screen.addRedirect()
    expect(requests).toHaveBeenNthCalledWith(1, '/redirects', {
      method: 'POST',
      body: { fromPath: '/old', toPath: '/new', statusCode: 301 },
    })
    expect(requests).toHaveBeenNthCalledWith(2, '/redirects')
    expect(screen.error.value).toBe('Could not add that redirect.')
    expect(screen.fromPath.value).toBe('')
    expect(screen.toPath.value).toBe('')
    expect(screen.adding.value).toBe(false)
  })

  it('deletes a redirect after confirmation, and leaves the list when delete fails or is cancelled', async () => {
    const screen = useSeoSettings()
    const rows = [redirect('a'), redirect('b', { source: 'unpublish' })]
    screen.redirects.value = rows
    requests.mockResolvedValueOnce(undefined)
    await screen.removeRedirect('a')
    expect(requests).toHaveBeenCalledWith('/redirects/a', { method: 'DELETE' })
    expect(screen.redirects.value.map((item) => item.id)).toEqual(['b'])
    expect(requests).toHaveBeenCalledTimes(1)

    requests.mockReset()
    requests.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Not allowed.'))
    await screen.removeRedirect('b')
    expect(screen.error.value).toBe('Not allowed.')
    expect(screen.redirects.value.map((item) => item.id)).toEqual(['b'])

    requests.mockRejectedValueOnce(new Error('offline'))
    await screen.removeRedirect('b')
    expect(screen.error.value).toBe('Could not delete that redirect.')
    expect(screen.redirects.value).toHaveLength(1)

    requests.mockReset()
    vi.stubGlobal('confirm', () => false)
    screen.error.value = 'keep'
    await screen.removeRedirect('b')
    expect(requests).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('keep')
    expect(screen.redirects.value).toHaveLength(1)
  })
})
