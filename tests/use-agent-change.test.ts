import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent } from 'vue'
import { ApiError, api } from '../app/utils/api'
import { useAgentChange, type Preview, type PreviewItem } from '../app/composables/useAgentChange'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const change: Preview['change'] = {
  id: 'chg_1',
  title: 'Rewrite the home page',
  status: 'published',
  reasonByAgent: 'The owner asked for a shorter intro.',
  tokenName: 'Claude at 3am',
  createdAt: '2026-01-01T00:00:00.000Z',
  publishedAt: '2026-01-02T00:00:00.000Z',
  undoOf: null,
  decision: null,
}

function preview(items: PreviewItem[], title = change.title): Preview {
  return { change: { ...change, title }, mode: 'after_publish', undoable: true, items }
}

const homePage: PreviewItem = {
  type: 'page',
  id: 'page_home',
  title: 'Home',
  path: '/',
  doc: null,
  hasBefore: true,
}

const menuPart: PreviewItem = {
  type: 'site_part',
  id: 'sp_main',
  title: 'Main menu',
  kind: 'menu',
  doc: null,
  hasBefore: false,
}

const home = { id: 'page_home', title: 'Home', path: '/', state: 'published' }
const about = { id: 'page_about', title: 'About', path: '/about', state: 'draft' }
const mainDoc = { schemaVersion: 1, items: [{ id: 'item_home', label: 'Home' }] }
const legalDoc = { schemaVersion: 1, items: [{ id: 'item_privacy', label: 'Privacy' }] }

const parts = {
  items: [
    { id: 'sp_header', kind: 'header', key: 'header' },
    { id: 'sp_main', kind: 'menu', key: 'main' },
    { id: 'sp_banner', kind: 'banner', key: 'banner' },
    { id: 'sp_legal', kind: 'menu', key: 'legal' },
    { id: 'sp_footer', kind: 'footer', key: 'footer' },
  ],
}

function mountChange(id: () => string = () => 'chg_1') {
  let result!: ReturnType<typeof useAgentChange>
  const { createApp } = createRenderer({
    patchProp() {},
    insert() {},
    remove() {},
    createElement: (tag) => ({ tag }),
    createText: (text) => ({ text }),
    createComment: (text) => ({ text }),
    setText() {},
    setElementText() {},
    parentNode: () => null,
    nextSibling: () => null,
  })
  const app = createApp(defineComponent({
    setup() {
      result = useAgentChange(id)
      return () => null
    },
  }))
  app.mount({ tag: 'root' })
  return { screen: result, unmount: () => app.unmount() }
}

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  apiMock.mockReset()
})

describe('useAgentChange', () => {
  it('loads a page change and does not ask for menus or pages', async () => {
    apiMock.mockResolvedValueOnce(preview([homePage]))
    const screen = useAgentChange(() => 'chg_1')
    expect(screen.loading.value).toBe(true)
    expect(screen.data.value).toBeNull()
    expect(screen.error.value).toBe('')
    expect(screen.menus.value).toEqual({})
    expect(screen.pages.value).toEqual([])

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes/chg_1/preview')
    expect(screen.data.value).toEqual(preview([homePage]))
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.menus.value).toEqual({})
    expect(screen.pages.value).toEqual([])
  })

  it('stays loading until the preview returns, and clears an earlier error while it waits', async () => {
    let resolvePreview: (value: Preview) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePreview = resolve }))
    const screen = useAgentChange(() => 'chg_1')
    screen.error.value = 'Earlier problem.'

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.data.value).toBeNull()
    resolvePreview(preview([homePage]))
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.data.value).toEqual(preview([homePage]))
  })

  it('reads the change id when it loads', async () => {
    let current = 'chg_1'
    const screen = useAgentChange(() => current)
    apiMock.mockResolvedValueOnce(preview([homePage], 'First'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/agent/changes/chg_1/preview')
    expect(screen.data.value?.change.title).toBe('First')

    current = 'chg_2'
    apiMock.mockResolvedValueOnce(preview([homePage], 'Second'))
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/changes/chg_2/preview')
    expect(screen.data.value?.change.title).toBe('Second')
    expect(screen.menus.value).toEqual({})
    expect(screen.pages.value).toEqual([])
  })

  it('loads every menu, and the page list, when the change touches a site part', async () => {
    apiMock
      .mockResolvedValueOnce(preview([homePage, menuPart]))
      .mockResolvedValueOnce({ items: [home, about] })
      .mockResolvedValueOnce(parts)
      .mockResolvedValueOnce({ doc: mainDoc })
      .mockResolvedValueOnce({ doc: legalDoc })
    const screen = useAgentChange(() => 'chg_1')
    screen.error.value = 'old'
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(5)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/agent/changes/chg_1/preview')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages?page=1&pageSize=100')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/site-parts')
    expect(apiMock).toHaveBeenNthCalledWith(4, '/site-parts/sp_main')
    expect(apiMock).toHaveBeenNthCalledWith(5, '/site-parts/sp_legal')
    expect(screen.data.value).toEqual(preview([homePage, menuPart]))
    expect(screen.pages.value).toEqual([home, about])
    expect(screen.menus.value).toEqual({ main: mainDoc, legal: legalDoc })
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('keeps the menus and pages from the last site part when the next change has none', async () => {
    const screen = useAgentChange(() => 'chg_1')
    apiMock
      .mockResolvedValueOnce(preview([menuPart]))
      .mockResolvedValueOnce({ items: [home] })
      .mockResolvedValueOnce({ items: [{ id: 'sp_main', kind: 'menu', key: 'main' }] })
      .mockResolvedValueOnce({ doc: mainDoc })
    await screen.load()

    apiMock.mockResolvedValueOnce(preview([homePage], 'Pages only'))
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(5)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/changes/chg_1/preview')
    expect(screen.data.value).toEqual(preview([homePage], 'Pages only'))
    expect(screen.pages.value).toEqual([home])
    expect(screen.menus.value).toEqual({ main: mainDoc })
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)
  })

  it('replaces the page list and stores an empty menu map when the site has no menu', async () => {
    const screen = useAgentChange(() => 'chg_1')
    apiMock
      .mockResolvedValueOnce(preview([menuPart], 'Had a menu'))
      .mockResolvedValueOnce({ items: [home] })
      .mockResolvedValueOnce({ items: [{ id: 'sp_main', kind: 'menu', key: 'main' }] })
      .mockResolvedValueOnce({ doc: mainDoc })
    await screen.load()

    apiMock
      .mockResolvedValueOnce(preview([menuPart], 'No menu now'))
      .mockResolvedValueOnce({ items: [about] })
      .mockResolvedValueOnce({ items: [{ id: 'sp_header', kind: 'header', key: 'header' }] })
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(7)
    expect(apiMock).toHaveBeenNthCalledWith(5, '/agent/changes/chg_1/preview')
    expect(apiMock).toHaveBeenNthCalledWith(6, '/pages?page=1&pageSize=100')
    expect(apiMock).toHaveBeenNthCalledWith(7, '/site-parts')
    expect(screen.data.value?.change.title).toBe('No menu now')
    expect(screen.pages.value).toEqual([about])
    expect(screen.menus.value).toEqual({})
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when opening fails, and a plain line for anything else', async () => {
    const screen = useAgentChange(() => 'chg_1')
    apiMock.mockResolvedValueOnce(preview([homePage], 'Still here'))
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That change is gone.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/changes/chg_1/preview')
    expect(screen.error.value).toBe('That change is gone.')
    expect(screen.loading.value).toBe(false)
    expect(screen.data.value).toEqual(preview([homePage], 'Still here'))

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not open this change.')
    expect(screen.loading.value).toBe(false)
    expect(screen.data.value).toEqual(preview([homePage], 'Still here'))
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('keeps the new preview when a later request fails, and shows the server message or a plain line', async () => {
    const screen = useAgentChange(() => 'chg_1')
    apiMock
      .mockResolvedValueOnce(preview([menuPart], 'First'))
      .mockResolvedValueOnce({ items: [home] })
      .mockResolvedValueOnce({ items: [{ id: 'sp_main', kind: 'menu', key: 'main' }] })
      .mockResolvedValueOnce({ doc: mainDoc })
    await screen.load()

    apiMock
      .mockResolvedValueOnce(preview([menuPart], 'Second'))
      .mockResolvedValueOnce({ items: [about] })
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Parts are down.'))
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(5, '/agent/changes/chg_1/preview')
    expect(apiMock).toHaveBeenNthCalledWith(6, '/pages?page=1&pageSize=100')
    expect(apiMock).toHaveBeenNthCalledWith(7, '/site-parts')
    expect(screen.data.value?.change.title).toBe('Second')
    expect(screen.error.value).toBe('Parts are down.')
    expect(screen.pages.value).toEqual([home])
    expect(screen.menus.value).toEqual({ main: mainDoc })
    expect(screen.loading.value).toBe(false)

    apiMock
      .mockResolvedValueOnce(preview([menuPart], 'Third'))
      .mockResolvedValueOnce({ items: [about] })
      .mockResolvedValueOnce(parts)
      .mockResolvedValueOnce({ doc: legalDoc })
      .mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(8, '/agent/changes/chg_1/preview')
    expect(apiMock).toHaveBeenNthCalledWith(9, '/pages?page=1&pageSize=100')
    expect(apiMock).toHaveBeenNthCalledWith(10, '/site-parts')
    expect(apiMock).toHaveBeenNthCalledWith(11, '/site-parts/sp_main')
    expect(apiMock).toHaveBeenNthCalledWith(12, '/site-parts/sp_legal')
    expect(screen.data.value?.change.title).toBe('Third')
    expect(screen.error.value).toBe('Could not open this change.')
    expect(screen.pages.value).toEqual([about])
    expect(screen.menus.value).toEqual({ main: mainDoc })
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(12)
  })

  it('stops polling when unmounted', async () => {
    vi.useFakeTimers()
    const publishing: Preview = { ...preview([homePage]), change: { ...change, status: 'publishing' } }
    apiMock.mockResolvedValue(publishing)
    const mounted = mountChange()
    await mounted.screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(400)
    expect(apiMock).toHaveBeenCalledTimes(2)

    mounted.unmount()
    await vi.advanceTimersByTimeAsync(2000)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('stops polling after the 150-poll cap while still publishing', async () => {
    vi.useFakeTimers()
    const publishing: Preview = { ...preview([homePage]), change: { ...change, status: 'publishing' } }
    apiMock.mockResolvedValue(publishing)
    const mounted = mountChange()
    await mounted.screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)

    // Advance well past 150 * 400ms = 60_000ms.
    await vi.advanceTimersByTimeAsync(80_000)
    expect(apiMock).toHaveBeenCalledTimes(151)
    mounted.unmount()
  })
})
