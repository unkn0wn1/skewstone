import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { SitePartListItem } from '../app/utils/site-parts'
import { defaultSitePartDoc } from '../shared/site-parts'
import { useSiteParts } from '../app/composables/useSiteParts'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const open = vi.fn(() => Promise.resolve())

function screenOf() {
  return useSiteParts(open)
}

function part(id: string, kind: SitePartListItem['kind'], key: string, label: string, over: Partial<SitePartListItem> = {}): SitePartListItem {
  return { id, kind, key, label, state: 'published', isLive: true, hasUnpublishedChanges: false, updatedAt: '2026-01-01T00:00:00.000Z', ...over }
}

const header = part('sp_header', 'header', 'header', 'Header')
const menu = part('sp_menu', 'menu', 'main', 'Main menu', { state: 'draft', isLive: false, hasUnpublishedChanges: true })
const footer = part('sp_footer', 'footer', 'footer', 'Footer')
const headerDoc = defaultSitePartDoc('header')
const menuDoc = defaultSitePartDoc('menu')
const footerDoc = defaultSitePartDoc('footer')

afterEach(() => {
  open.mockReset()
  apiMock.mockReset()
})

describe('useSiteParts', () => {
  it('loads the list, then each part, and stores the draft', async () => {
    apiMock.mockResolvedValueOnce({ items: [header, menu] }).mockResolvedValueOnce({ doc: headerDoc }).mockResolvedValueOnce({ doc: menuDoc })
    const screen = screenOf()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.docs.value).toEqual({})
    expect(screen.error.value).toBe('')
    expect(screen.newMenuLabel.value).toBe('')
    expect(screen.creating.value).toBe(false)

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/site-parts')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/site-parts/sp_header')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/site-parts/sp_menu')
    expect(screen.items.value).toEqual([header, menu])
    expect(screen.docs.value).toEqual({ sp_header: headerDoc, sp_menu: menuDoc })
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('replaces the stored drafts, including when the next list is empty', async () => {
    apiMock
      .mockResolvedValueOnce({ items: [header, footer] })
      .mockResolvedValueOnce({ doc: headerDoc })
      .mockResolvedValueOnce({ doc: footerDoc })
      .mockResolvedValueOnce({ items: [] })
    const screen = screenOf()
    await screen.load()
    expect(screen.docs.value).toEqual({ sp_header: headerDoc, sp_footer: footerDoc })

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(4)
    expect(apiMock).toHaveBeenNthCalledWith(4, '/site-parts')
    expect(screen.items.value).toEqual([])
    expect(screen.docs.value).toEqual({})
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('stays loading until every part has loaded, and clears an earlier error while it waits', async () => {
    let resolveList: (value: { items: SitePartListItem[] }) => void = () => {}
    let resolveHeader: (value: { doc: typeof headerDoc }) => void = () => {}
    let resolveMenu: (value: { doc: typeof menuDoc }) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveHeader = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveMenu = resolve }))
    const screen = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.items.value = [footer]
    screen.docs.value = { sp_footer: footerDoc }

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([footer])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/site-parts')

    resolveList({ items: [header, menu] })
    await Promise.resolve()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([header, menu])
    expect(screen.docs.value).toEqual({ sp_footer: footerDoc })
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/site-parts/sp_header')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/site-parts/sp_menu')

    resolveHeader({ doc: headerDoc })
    expect(screen.loading.value).toBe(true)
    expect(screen.docs.value).toEqual({ sp_footer: footerDoc })
    resolveMenu({ doc: menuDoc })
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.docs.value).toEqual({ sp_header: headerDoc, sp_menu: menuDoc })
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when the list fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    const screen = screenOf()
    screen.items.value = [header]
    screen.docs.value = { sp_header: headerDoc }
    await screen.load()
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.items.value).toEqual([header])
    expect(screen.docs.value).toEqual({ sp_header: headerDoc })
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/site-parts')

    apiMock.mockResolvedValueOnce({ items: [menu] }).mockResolvedValueOnce({ doc: menuDoc })
    await screen.load()
    expect(screen.items.value).toEqual([menu])
    expect(screen.docs.value).toEqual({ sp_menu: menuDoc })
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load the site parts.')
    expect(screen.items.value).toEqual([menu])
    expect(screen.docs.value).toEqual({ sp_menu: menuDoc })
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('shows the server message when a part fails to load, and keeps the drafts already stored', async () => {
    apiMock.mockResolvedValueOnce({ items: [header] }).mockResolvedValueOnce({ doc: headerDoc })
    const screen = screenOf()
    await screen.load()

    apiMock
      .mockResolvedValueOnce({ items: [header, menu] })
      .mockRejectedValueOnce(new ApiError(404, 'not_found', 'That part is gone.'))
      .mockResolvedValueOnce({ doc: menuDoc })
    await screen.load()
    expect(screen.error.value).toBe('That part is gone.')
    expect(screen.items.value).toEqual([header, menu])
    expect(screen.docs.value).toEqual({ sp_header: headerDoc })
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/site-parts')
    expect(apiMock).toHaveBeenNthCalledWith(4, '/site-parts/sp_header')
    expect(apiMock).toHaveBeenNthCalledWith(5, '/site-parts/sp_menu')

    apiMock.mockResolvedValueOnce({ items: [footer] }).mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load the site parts.')
    expect(screen.items.value).toEqual([footer])
    expect(screen.docs.value).toEqual({ sp_header: headerDoc })
    expect(screen.loading.value).toBe(false)
  })

  it('does not add a menu until the name has text', async () => {
    const screen = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.items.value = [header]
    await screen.createMenu()
    screen.newMenuLabel.value = '   '
    await screen.createMenu()
    expect(apiMock).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(screen.creating.value).toBe(false)
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.newMenuLabel.value).toBe('   ')
    expect(screen.items.value).toEqual([header])
    expect(screen.loading.value).toBe(true)
  })

  it('posts the trimmed menu name and opens the new part', async () => {
    let resolveCreate: (value: { id: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveCreate = resolve }))
    const screen = screenOf()
    screen.loading.value = false
    screen.newMenuLabel.value = '  Footer links  '
    screen.error.value = 'Earlier problem.'
    screen.items.value = [header]

    const pending = screen.createMenu()

    expect(screen.creating.value).toBe(true)
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/site-parts', { method: 'POST', body: { kind: 'menu', label: 'Footer links' } })
    expect(open).not.toHaveBeenCalled()

    resolveCreate({ id: 'sp_new' })
    await pending
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('/site-parts/sp_new')
    expect(screen.creating.value).toBe(true)
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.newMenuLabel.value).toBe('  Footer links  ')
    expect(screen.items.value).toEqual([header])
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when adding a menu fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That name is already in use.'))
    const screen = screenOf()
    screen.loading.value = false
    screen.newMenuLabel.value = 'Footer links'
    screen.items.value = [menu]
    screen.docs.value = { sp_menu: menuDoc }
    await screen.createMenu()
    expect(screen.error.value).toBe('That name is already in use.')
    expect(screen.creating.value).toBe(false)
    expect(screen.newMenuLabel.value).toBe('Footer links')
    expect(screen.items.value).toEqual([menu])
    expect(screen.docs.value).toEqual({ sp_menu: menuDoc })
    expect(screen.loading.value).toBe(false)
    expect(open).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/site-parts', { method: 'POST', body: { kind: 'menu', label: 'Footer links' } })

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.createMenu()
    expect(screen.error.value).toBe('Could not add that menu.')
    expect(screen.creating.value).toBe(false)
    expect(screen.newMenuLabel.value).toBe('Footer links')
    expect(screen.items.value).toEqual([menu])
    expect(open).not.toHaveBeenCalled()
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce({ id: 'sp_new' })
    open.mockRejectedValueOnce(new Error('navigation failed'))
    await screen.createMenu()
    expect(apiMock).toHaveBeenLastCalledWith('/site-parts', { method: 'POST', body: { kind: 'menu', label: 'Footer links' } })
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('/site-parts/sp_new')
    expect(screen.error.value).toBe('Could not add that menu.')
    expect(screen.creating.value).toBe(false)
    expect(screen.newMenuLabel.value).toBe('Footer links')
  })

  it('posts a header or a footer and opens the new part', async () => {
    apiMock.mockResolvedValueOnce({ id: 'sp_header_new' })
    const screen = screenOf()
    screen.loading.value = false
    await screen.createHeader()
    expect(apiMock).toHaveBeenCalledWith('/site-parts', { method: 'POST', body: { kind: 'header', label: 'Header' } })
    expect(open).toHaveBeenCalledWith('/site-parts/sp_header_new')
    expect(screen.creating.value).toBe(true)
    expect(screen.error.value).toBe('')

    apiMock.mockResolvedValueOnce({ id: 'sp_footer_new' })
    const footer = screenOf()
    footer.loading.value = false
    await footer.createFooter()
    expect(apiMock).toHaveBeenLastCalledWith('/site-parts', { method: 'POST', body: { kind: 'footer', label: 'Footer' } })
    expect(open).toHaveBeenLastCalledWith('/site-parts/sp_footer_new')
    expect(footer.creating.value).toBe(true)
  })

  it('shows the server message when adding a header or footer fails, and resets creating', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'This site already has a header.'))
    const screen = screenOf()
    screen.loading.value = false
    await screen.createHeader()
    expect(screen.error.value).toBe('This site already has a header.')
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.createFooter()
    expect(screen.error.value).toBe('Could not add that footer.')
    expect(screen.creating.value).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })
})
