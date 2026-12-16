import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { usePagesList, type PagesListItem, type PagesListKit, type PagesListKitChoice, type PagesListTemplate } from '../app/composables/usePagesList'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const open = vi.fn(async () => {})

const appeal: PagesListItem = {
  id: 'page_1',
  title: 'Appeal',
  path: '/appeal',
  template: 'campaign',
  state: 'published',
  hasUnpublishedChanges: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const haven: PagesListKit = { key: 'haven', label: 'Haven', summary: 'A calm kit' }
const riverside: PagesListKit = { key: 'riverside', label: 'Riverside', summary: 'A riverside kit' }
const about: PagesListKitChoice = { key: 'about', title: 'About', path: '/about' }
const give: PagesListKitChoice = { key: 'give', title: 'Give', path: '/about/give' }

const home: PagesListTemplate = { key: 'home', label: 'Home', live: true }
const standard: PagesListTemplate = { key: 'standard', label: 'Standard', live: true }
const hidden: PagesListTemplate = { key: 'drafty', label: 'Drafty', live: false }
const story: PagesListTemplate = { key: 'story', label: 'Story' }

const fallbackTemplates = [
  { key: 'standard', label: 'Standard' },
  { key: 'home', label: 'Home' },
  { key: 'campaign', label: 'Campaign' },
  { key: 'story', label: 'Story' },
]

const pluginNote = 'This kit uses plugin sections. They need to be installed, or creating the page will say which section is not allowed.'

function screenOf() {
  return usePagesList(open)
}

function kitBody(over: Record<string, unknown> = {}) {
  return {
    ready: false,
    plugins: null,
    unresolved: { media: [], embeds: [] },
    uploads: [] as { key: string }[],
    embeds: [] as { key: string; provider: string; name: string; config: Record<string, string> }[],
    choices: [] as PagesListKitChoice[],
    pages: [] as { pages: Record<string, unknown>[] }[],
    ...over,
  }
}

afterEach(() => {
  open.mockReset()
  apiMock.mockReset()
})

describe('usePagesList', () => {
  it('loads pages for the current search and state', async () => {
    apiMock.mockResolvedValueOnce({ items: [appeal], total: 1 })
    const screen = screenOf()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.total.value).toBe(0)
    expect(screen.search.value).toBe('')
    expect(screen.state.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.creating.value).toBe(false)
    expect(screen.showNew.value).toBe(false)
    expect(screen.newTitle.value).toBe('')
    expect(screen.newTemplate.value).toBe('standard')
    expect(screen.templates.value).toEqual([])
    expect(screen.kitMode.value).toBe(false)
    expect(screen.kits.value).toEqual([])
    expect(screen.kitKey.value).toBe('')
    expect(screen.kitPages.value).toEqual([])
    expect(screen.kitPageKey.value).toBe('')
    expect(screen.kitNote.value).toBe('')

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages?')
    expect(screen.items.value).toEqual([appeal])
    expect(screen.total.value).toBe(1)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(open).not.toHaveBeenCalled()

    screen.search.value = 'new page'
    screen.state.value = 'draft'
    apiMock.mockResolvedValueOnce({ items: [], total: 0 })
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/pages?search=new+page&state=draft')
    expect(screen.items.value).toEqual([])
    expect(screen.total.value).toBe(0)

    screen.search.value = ''
    screen.state.value = 'published'
    apiMock.mockResolvedValueOnce({ items: [appeal], total: 3 })
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/pages?state=published')
    expect(screen.items.value).toEqual([appeal])
    expect(screen.total.value).toBe(3)
    expect(screen.loading.value).toBe(false)
  })

  it('stays loading until the list returns, and clears an earlier error while it waits', async () => {
    let resolveList: (value: { items: PagesListItem[]; total: number }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const screen = screenOf()
    screen.loading.value = false
    screen.error.value = 'Earlier problem.'
    screen.items.value = [appeal]
    screen.total.value = 4

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([appeal])
    expect(screen.total.value).toBe(4)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages?')

    resolveList({ items: [], total: 0 })
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([])
    expect(screen.total.value).toBe(0)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when the list fails, and a plain line for anything else', async () => {
    const screen = screenOf()
    screen.items.value = [appeal]
    screen.total.value = 4
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Pages are down.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/pages?')
    expect(screen.error.value).toBe('Pages are down.')
    expect(screen.items.value).toEqual([appeal])
    expect(screen.total.value).toBe(4)
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load pages.')
    expect(screen.items.value).toEqual([appeal])
    expect(screen.total.value).toBe(4)
    expect(screen.loading.value).toBe(false)
  })

  it('keeps live page types, prefers standard, and otherwise takes the first', async () => {
    apiMock.mockResolvedValueOnce({ items: [home, standard, hidden, story] })
    const screen = screenOf()
    screen.error.value = 'Pages are down.'
    screen.loading.value = false
    screen.newTemplate.value = 'campaign'

    await screen.loadTemplates()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/templates')
    expect(screen.templates.value).toEqual([home, standard, story])
    expect(screen.newTemplate.value).toBe('standard')
    expect(screen.error.value).toBe('Pages are down.')
    expect(screen.loading.value).toBe(false)

    screen.newTemplate.value = 'campaign'
    apiMock.mockResolvedValueOnce({ items: [story, home] })
    await screen.loadTemplates()
    expect(screen.templates.value).toEqual([story, home])
    expect(screen.newTemplate.value).toBe('story')

    screen.newTemplate.value = 'campaign'
    apiMock.mockResolvedValueOnce({ items: [hidden] })
    await screen.loadTemplates()
    expect(screen.templates.value).toEqual([])
    expect(screen.newTemplate.value).toBe('campaign')

    apiMock.mockResolvedValueOnce({ items: [] })
    await screen.loadTemplates()
    expect(screen.templates.value).toEqual([])
    expect(screen.newTemplate.value).toBe('campaign')
  })

  it('uses the built-in page types when the list fails, and leaves the chosen type and the error', async () => {
    const screen = screenOf()
    screen.newTemplate.value = 'campaign'
    screen.error.value = 'Pages are down.'
    screen.loading.value = false
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Page types are hidden.'))
    await screen.loadTemplates()
    expect(screen.templates.value).toEqual(fallbackTemplates)
    expect(screen.newTemplate.value).toBe('campaign')
    expect(screen.error.value).toBe('Pages are down.')
    expect(screen.loading.value).toBe(false)

    screen.templates.value = [home]
    screen.newTemplate.value = 'home'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadTemplates()
    expect(screen.templates.value).toEqual(fallbackTemplates)
    expect(screen.newTemplate.value).toBe('home')
    expect(screen.error.value).toBe('Pages are down.')
  })

  it('loads kits and the first kit’s pages, and skips the request when kits are already loaded', async () => {
    apiMock.mockResolvedValueOnce({ kits: [haven, riverside] }).mockResolvedValueOnce(kitBody({ plugins: 'official', choices: [about, give] }))
    const screen = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.kitNote.value = 'Old note.'

    await screen.openKitPages()

    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/kits')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'pages' } })
    expect(screen.kitMode.value).toBe(true)
    expect(screen.kits.value).toEqual([haven, riverside])
    expect(screen.kitKey.value).toBe('haven')
    expect(screen.kitPages.value).toEqual([about, give])
    expect(screen.kitPageKey.value).toBe('about')
    expect(screen.kitNote.value).toBe(pluginNote)
    expect(screen.error.value).toBe('')

    apiMock.mockClear()
    screen.kitNote.value = 'Old note.'
    screen.error.value = 'Earlier problem.'
    screen.kitKey.value = 'riverside'
    await screen.openKitPages()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.kitMode.value).toBe(true)
    expect(screen.kitKey.value).toBe('riverside')
    expect(screen.kitPages.value).toEqual([about, give])
    expect(screen.kitNote.value).toBe('')
    expect(screen.error.value).toBe('')
  })

  it('does not load kit pages when the kit list is empty', async () => {
    apiMock.mockResolvedValueOnce({ kits: [] })
    const screen = screenOf()
    await screen.openKitPages()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/kits')
    expect(screen.kitMode.value).toBe(true)
    expect(screen.kits.value).toEqual([])
    expect(screen.kitKey.value).toBe('')
    expect(screen.kitPages.value).toEqual([])
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when kits fail to load, and a plain line for anything else', async () => {
    const screen = screenOf()
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Kits are down.'))
    await screen.openKitPages()
    expect(screen.kitMode.value).toBe(true)
    expect(screen.kits.value).toEqual([])
    expect(screen.kitKey.value).toBe('')
    expect(screen.error.value).toBe('Kits are down.')
    expect(screen.kitNote.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.openKitPages()
    expect(screen.error.value).toBe('Could not load the kits.')
    expect(screen.kitMode.value).toBe(true)
    expect(screen.kits.value).toEqual([])
  })

  it('loads the chosen kit’s pages and sets the plugin note only for an official kit', async () => {
    const screen = screenOf()
    screen.kitKey.value = 'haven'
    screen.kitPages.value = [give]
    screen.kitPageKey.value = 'give'
    screen.kitNote.value = 'Old note.'
    screen.error.value = 'Earlier problem.'
    apiMock.mockResolvedValueOnce(kitBody({ plugins: null, choices: [about, give] }))

    await screen.loadKitPages()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/kits/get', { method: 'POST', body: { key: 'haven', part: 'pages' } })
    expect(screen.kitPages.value).toEqual([about, give])
    expect(screen.kitPageKey.value).toBe('about')
    expect(screen.kitNote.value).toBe('')
    expect(screen.error.value).toBe('Earlier problem.')

    screen.kitKey.value = 'riverside'
    apiMock.mockResolvedValueOnce(kitBody({ plugins: 'official', choices: [] }))
    await screen.loadKitPages()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/get', { method: 'POST', body: { key: 'riverside', part: 'pages' } })
    expect(screen.kitPages.value).toEqual([])
    expect(screen.kitPageKey.value).toBe('')
    expect(screen.kitNote.value).toBe(pluginNote)
    expect(screen.error.value).toBe('Earlier problem.')
  })

  it('clears the kit page choice and does not request when no kit is chosen', async () => {
    const screen = screenOf()
    screen.kitPages.value = [about]
    screen.kitPageKey.value = 'about'
    screen.kitNote.value = 'Old note.'
    await screen.loadKitPages()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.kitPages.value).toEqual([])
    expect(screen.kitPageKey.value).toBe('')
    expect(screen.kitNote.value).toBe('')
  })

  it('shows the server message when a kit’s pages fail, and a plain line for anything else', async () => {
    const screen = screenOf()
    screen.kitKey.value = 'haven'
    screen.kits.value = [haven]
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That kit is gone.'))
    await screen.loadKitPages()
    expect(screen.error.value).toBe('That kit is gone.')
    expect(screen.kitPages.value).toEqual([])
    expect(screen.kitPageKey.value).toBe('')
    expect(screen.kitNote.value).toBe('')
    expect(screen.kits.value).toEqual([haven])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadKitPages()
    expect(screen.error.value).toBe('Could not load that kit.')
    expect(screen.kitPages.value).toEqual([])
  })

  it('does not create a page until the title has text', async () => {
    const screen = screenOf()
    screen.showNew.value = true
    await screen.createPage()
    screen.newTitle.value = '   '
    await screen.createPage()
    expect(apiMock).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(screen.creating.value).toBe(false)
    expect(screen.showNew.value).toBe(true)
    expect(screen.error.value).toBe('')
  })

  it('creates a page from the trimmed title and the chosen type, then opens it', async () => {
    let resolveCreate: (value: { page: { id: string } }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveCreate = resolve }))
    const screen = screenOf()
    screen.newTitle.value = '  Spring appeal  '
    screen.newTemplate.value = 'campaign'
    screen.showNew.value = true
    screen.error.value = 'Earlier problem.'

    const pending = screen.createPage()

    expect(screen.creating.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.showNew.value).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages', { method: 'POST', body: { title: 'Spring appeal', template: 'campaign' } })

    resolveCreate({ page: { id: 'page_9' } })
    await pending
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('/pages/page_9')
    expect(screen.showNew.value).toBe(false)
    expect(screen.creating.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.newTitle.value).toBe('  Spring appeal  ')
    expect(screen.newTemplate.value).toBe('campaign')
  })

  it('shows the server message when creating a page fails, and a plain line for anything else', async () => {
    const screen = screenOf()
    screen.newTitle.value = 'Appeal'
    screen.newTemplate.value = 'standard'
    screen.showNew.value = true
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'A page with that title already exists.'))
    await screen.createPage()
    expect(screen.error.value).toBe('A page with that title already exists.')
    expect(screen.showNew.value).toBe(true)
    expect(screen.creating.value).toBe(false)
    expect(screen.newTitle.value).toBe('Appeal')
    expect(open).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.createPage()
    expect(screen.error.value).toBe('Could not create that page.')
    expect(screen.showNew.value).toBe(true)
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce({ page: { id: 'page_9' } })
    open.mockRejectedValueOnce(new Error('nav'))
    await screen.createPage()
    expect(screen.showNew.value).toBe(false)
    expect(screen.error.value).toBe('Could not create that page.')
    expect(screen.creating.value).toBe(false)
    expect(open).toHaveBeenCalledWith('/pages/page_9')
  })

  it('does not import a kit page until a kit and a page are chosen', async () => {
    const screen = screenOf()
    screen.showNew.value = true
    screen.kitPageKey.value = 'about'
    await screen.createFromKit()
    screen.kitKey.value = 'haven'
    screen.kitPageKey.value = ''
    await screen.createFromKit()
    expect(apiMock).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(screen.creating.value).toBe(false)
    expect(screen.showNew.value).toBe(true)
  })

  it('creates a kit page with no pictures or embeds and opens it', async () => {
    const page = { title: 'About', path: '/about' }
    apiMock
      .mockResolvedValueOnce(kitBody({ unresolved: { media: ['missing.jpg'], embeds: [] } }))
      .mockResolvedValueOnce(kitBody({ ready: true, pages: [{ pages: [page] }] }))
      .mockResolvedValueOnce({ pages_created: [{ page_id: 'page_about' }] })
    const screen = screenOf()
    screen.kitKey.value = 'haven'
    screen.kitPageKey.value = 'about'
    screen.showNew.value = true
    screen.error.value = 'Earlier problem.'

    await screen.createFromKit()

    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'pages', page_key: 'about' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'pages', page_key: 'about', media_ids: {}, embed_ids: {} } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/pages/build', { method: 'POST', body: { pages: [page] } })
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('/pages/page_about')
    expect(screen.showNew.value).toBe(false)
    expect(screen.creating.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('imports pictures in batches of 20, creates embeds, then builds the page', async () => {
    const keys = Array.from({ length: 21 }, (_, i) => `pic-${i}.jpg`)
    const film = { key: 'film', provider: 'vimeo', name: 'Film', config: { videoId: '76979871' } }
    const map = { key: 'map', provider: 'iframe', name: 'Map', config: { url: 'https://example.com/map' } }
    const firstIds = Object.fromEntries(keys.slice(0, 20).map((key) => [key, `id:${key}`]))
    const lastIds = { [keys[20]!]: `id:${keys[20]}` }
    const mediaIds = { ...firstIds, ...lastIds }
    const page = { title: 'About', sections: [{ type: 'RichText' }] }
    apiMock
      .mockResolvedValueOnce(kitBody({ uploads: keys.map((key) => ({ key })), embeds: [film, map] }))
      .mockResolvedValueOnce({ media_ids: firstIds })
      .mockResolvedValueOnce({ media_ids: lastIds })
      .mockResolvedValueOnce({ id: 'emb_film' })
      .mockResolvedValueOnce({ id: 'emb_map' })
      .mockResolvedValueOnce(kitBody({ ready: true, pages: [{ pages: [page] }] }))
      .mockResolvedValueOnce({ pages_created: [{ page_id: 'page_about' }] })
    const screen = screenOf()
    screen.kitKey.value = 'haven'
    screen.kitPageKey.value = 'about'
    screen.showNew.value = true

    await screen.createFromKit()

    expect(apiMock).toHaveBeenCalledTimes(7)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'pages', page_key: 'about' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/import', { method: 'POST', body: { key: 'haven', media: keys.slice(0, 20), reason: 'Imported pictures from a site kit' } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/kits/import', { method: 'POST', body: { key: 'haven', media: keys.slice(20), reason: 'Imported pictures from a site kit' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/embeds', { method: 'POST', body: { provider: 'vimeo', name: 'Film', config: { videoId: '76979871' } } })
    expect(apiMock).toHaveBeenNthCalledWith(5, '/embeds', { method: 'POST', body: { provider: 'iframe', name: 'Map', config: { url: 'https://example.com/map' } } })
    expect(apiMock).toHaveBeenNthCalledWith(6, '/kits/get', {
      method: 'POST',
      body: { key: 'haven', part: 'pages', page_key: 'about', media_ids: mediaIds, embed_ids: { film: 'emb_film', map: 'emb_map' } },
    })
    expect(apiMock).toHaveBeenNthCalledWith(7, '/pages/build', { method: 'POST', body: { pages: [page] } })
    expect(open).toHaveBeenCalledWith('/pages/page_about')
    expect(screen.showNew.value).toBe(false)
    expect(screen.creating.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('stops when the kit page is unresolved, empty, or not created', async () => {
    const screen = screenOf()
    screen.kitKey.value = 'haven'
    screen.kitPageKey.value = 'about'
    screen.showNew.value = true
    let resolveFirst: (value: ReturnType<typeof kitBody>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve })).mockResolvedValueOnce(kitBody({ ready: false }))
    const pending = screen.createFromKit()
    expect(screen.creating.value).toBe(true)
    expect(screen.error.value).toBe('')
    resolveFirst(kitBody())
    await pending
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'pages', page_key: 'about', media_ids: {}, embed_ids: {} } })
    expect(screen.error.value).toBe('Some pictures or forms in this page are still unresolved.')
    expect(screen.showNew.value).toBe(true)
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce(kitBody()).mockResolvedValueOnce(kitBody({ ready: true, pages: [] }))
    await screen.createFromKit()
    expect(apiMock).toHaveBeenCalledTimes(4)
    expect(screen.error.value).toBe('That kit page has nothing to create.')
    expect(screen.showNew.value).toBe(true)
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    apiMock
      .mockResolvedValueOnce(kitBody())
      .mockResolvedValueOnce(kitBody({ ready: true, pages: [{ pages: [{ title: 'About' }] }] }))
      .mockResolvedValueOnce({ pages_created: [] })
    await screen.createFromKit()
    expect(apiMock).toHaveBeenNthCalledWith(7, '/pages/build', { method: 'POST', body: { pages: [{ title: 'About' }] } })
    expect(screen.error.value).toBe('The page was not created.')
    expect(screen.showNew.value).toBe(true)
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })

  it('shows the server message when a kit page fails, and a plain line for anything else', async () => {
    const screen = screenOf()
    screen.kitKey.value = 'haven'
    screen.kitPageKey.value = 'about'
    screen.showNew.value = true
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That section is not allowed.'))
    await screen.createFromKit()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.error.value).toBe('That section is not allowed.')
    expect(screen.showNew.value).toBe(true)
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    apiMock.mockClear()
    apiMock
      .mockResolvedValueOnce(kitBody({ uploads: [{ key: 'a.jpg' }], embeds: [{ key: 'film', provider: 'vimeo', name: 'Film', config: { videoId: '1' } }] }))
      .mockRejectedValueOnce(new Error('offline'))
    await screen.createFromKit()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'pages', page_key: 'about' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/import', { method: 'POST', body: { key: 'haven', media: ['a.jpg'], reason: 'Imported pictures from a site kit' } })
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.error.value).toBe('Could not create that page.')
    expect(screen.showNew.value).toBe(true)
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })
})
