import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { PageEditor } from '../app/utils/page-editor'
import { usePageVersions, type PageVersionsItem } from '../app/composables/usePageVersions'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function version(id: string, over: Partial<PageVersionsItem> = {}): PageVersionsItem {
  return {
    id,
    number: 1,
    kind: 'edited',
    summary: null,
    sealed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    isLive: false,
    isDraft: false,
    ...over,
  }
}

const current = version('ver_draft', { number: 4, kind: 'autosave', isDraft: true, sealed: false })
const named = version('ver_named', { number: 3, kind: 'checkpoint', summary: 'Before I try something' })

function editorOf(pageId = 'page_1') {
  return {
    pageId,
    doc: { title: 'Old title' },
    revision: 4,
    title: 'Old title',
    flush: vi.fn(() => Promise.resolve()),
  }
}

function open(pageId = 'page_1') {
  const holder = { editor: editorOf(pageId) }
  const screen = usePageVersions(() => holder.editor as unknown as PageEditor)
  return { holder, screen }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('usePageVersions', () => {
  it('loads versions for the current page', async () => {
    const { screen, holder } = open()
    expect(screen.versions.value).toEqual([])
    expect(screen.versionError.value).toBe('')
    expect(screen.versionName.value).toBe('')
    expect(screen.savingVersion.value).toBe(false)

    screen.versionError.value = 'Earlier problem.'
    screen.versions.value = [named]
    let resolveList: (value: { items: PageVersionsItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const pending = screen.loadVersions()
    expect(screen.versionError.value).toBe('')
    expect(screen.versions.value).toEqual([named])
    expect(screen.savingVersion.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/versions')

    resolveList({ items: [current, named] })
    await pending
    expect(screen.versions.value).toEqual([current, named])
    expect(screen.versionError.value).toBe('')
    expect(screen.savingVersion.value).toBe(false)

    holder.editor = editorOf('page_2')
    apiMock.mockResolvedValueOnce({ items: [named] })
    await screen.loadVersions()
    expect(apiMock).toHaveBeenLastCalledWith('/pages/page_2/versions')
    expect(screen.versions.value).toEqual([named])
    expect(screen.versionError.value).toBe('')
  })

  it('shows the server message when history fails, and a plain line for anything else', async () => {
    const { screen } = open()
    screen.versions.value = [named]
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'History is down.'))
    await screen.loadVersions()
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/versions')
    expect(screen.versionError.value).toBe('History is down.')
    expect(screen.versions.value).toEqual([named])

    apiMock.mockResolvedValueOnce({ items: [current] })
    await screen.loadVersions()
    expect(screen.versions.value).toEqual([current])
    expect(screen.versionError.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadVersions()
    expect(screen.versionError.value).toBe('Could not load history.')
    expect(screen.versions.value).toEqual([current])
  })

  it('does not save a version until the name has text', async () => {
    const { screen, holder } = open()
    screen.versionError.value = 'Earlier problem.'
    screen.versions.value = [current]
    await screen.saveVersion()
    screen.versionName.value = '   '
    await screen.saveVersion()
    expect(holder.editor.flush).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.savingVersion.value).toBe(false)
    expect(screen.versionError.value).toBe('Earlier problem.')
    expect(screen.versionName.value).toBe('   ')
    expect(screen.versions.value).toEqual([current])
  })

  it('flushes, posts the trimmed name, and reloads history', async () => {
    const { screen, holder } = open()
    screen.versionName.value = '  Before the fair  '
    screen.versionError.value = 'Earlier problem.'
    screen.versions.value = [current]
    let resolveFlush: () => void = () => {}
    let resolveSave: (value: Record<string, never>) => void = () => {}
    let resolveList: (value: { items: PageVersionsItem[] }) => void = () => {}
    holder.editor.flush.mockReturnValueOnce(new Promise<void>((resolve) => { resolveFlush = resolve }))
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))

    const pending = screen.saveVersion()
    expect(screen.savingVersion.value).toBe(true)
    expect(holder.editor.flush).toHaveBeenCalledTimes(1)
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.versionName.value).toBe('  Before the fair  ')
    expect(screen.versionError.value).toBe('Earlier problem.')
    expect(screen.versions.value).toEqual([current])

    resolveFlush()
    await Promise.resolve()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/checkpoint', { method: 'POST', body: { summary: 'Before the fair' } })
    expect(screen.savingVersion.value).toBe(true)
    expect(screen.versionName.value).toBe('  Before the fair  ')

    resolveSave({})
    await Promise.resolve()
    expect(screen.versionName.value).toBe('')
    expect(screen.savingVersion.value).toBe(true)
    expect(screen.versionError.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_1/versions')

    resolveList({ items: [named, current] })
    await pending
    expect(screen.versions.value).toEqual([named, current])
    expect(screen.versionError.value).toBe('')
    expect(screen.savingVersion.value).toBe(false)
    expect(screen.versionName.value).toBe('')
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const { screen, holder } = open()
    screen.versionName.value = '  Before the fair  '
    screen.versions.value = [current]
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Say a little more.'))
    await screen.saveVersion()
    expect(holder.editor.flush).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/checkpoint', { method: 'POST', body: { summary: 'Before the fair' } })
    expect(screen.versionError.value).toBe('Say a little more.')
    expect(screen.versionName.value).toBe('  Before the fair  ')
    expect(screen.savingVersion.value).toBe(false)
    expect(screen.versions.value).toEqual([current])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.saveVersion()
    expect(screen.versionError.value).toBe('Could not save that version.')
    expect(screen.versionName.value).toBe('  Before the fair  ')
    expect(screen.savingVersion.value).toBe(false)
    expect(screen.versions.value).toEqual([current])

    holder.editor.flush.mockRejectedValueOnce(new Error('offline'))
    await screen.saveVersion()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.versionError.value).toBe('Could not save that version.')
    expect(screen.savingVersion.value).toBe(false)
    expect(screen.versionName.value).toBe('  Before the fair  ')
    expect(screen.versions.value).toEqual([current])
  })

  it('keeps the cleared name when the history reload after a save fails', async () => {
    const { screen, holder } = open()
    screen.versionName.value = 'Before the fair'
    screen.versions.value = [current]
    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(500, 'internal', 'History is down.'))
    await screen.saveVersion()
    expect(holder.editor.flush).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1/checkpoint', { method: 'POST', body: { summary: 'Before the fair' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_1/versions')
    expect(screen.versionName.value).toBe('')
    expect(screen.versionError.value).toBe('History is down.')
    expect(screen.versions.value).toEqual([current])
    expect(screen.savingVersion.value).toBe(false)

    screen.versionName.value = 'Again'
    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'))
    await screen.saveVersion()
    expect(screen.versionError.value).toBe('Could not load history.')
    expect(screen.versionName.value).toBe('')
    expect(screen.savingVersion.value).toBe(false)
    expect(screen.versions.value).toEqual([current])
  })

  it('flushes, posts the restore, and puts that version on the editor', async () => {
    const { screen, holder } = open()
    const restored = { title: 'Fair day', blocks: [] }
    const restoredVersion = version('ver_restored', { number: 5, kind: 'restored', summary: 'Restored', isDraft: true, sealed: false })
    let resolveFlush: () => void = () => {}
    let resolveRestore: (value: { revision: number; doc: typeof restored }) => void = () => {}
    let resolveList: (value: { items: PageVersionsItem[] }) => void = () => {}
    holder.editor.flush.mockReturnValueOnce(new Promise<void>((resolve) => { resolveFlush = resolve }))
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveRestore = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    screen.versionError.value = 'Earlier problem.'

    const pending = screen.restore('ver_named')
    expect(holder.editor.flush).toHaveBeenCalledTimes(1)
    expect(apiMock).not.toHaveBeenCalled()
    expect(holder.editor.revision).toBe(4)
    expect(holder.editor.title).toBe('Old title')
    expect(holder.editor.doc).toEqual({ title: 'Old title' })
    expect(screen.versionError.value).toBe('Earlier problem.')

    resolveFlush()
    await Promise.resolve()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/versions/ver_named/restore', { method: 'POST', body: {} })
    expect(holder.editor.revision).toBe(4)

    resolveRestore({ revision: 9, doc: restored })
    await Promise.resolve()
    expect(holder.editor.doc).toEqual(restored)
    expect(holder.editor.revision).toBe(9)
    expect(holder.editor.title).toBe('Fair day')
    expect(screen.versionError.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_1/versions')

    resolveList({ items: [restoredVersion] })
    await pending
    expect(screen.versions.value).toEqual([restoredVersion])
    expect(screen.versionError.value).toBe('')
    expect(screen.savingVersion.value).toBe(false)
    expect(holder.editor.title).toBe('Fair day')
  })

  it('shows the server message when a restore fails, and a plain line for anything else', async () => {
    const { screen, holder } = open()
    screen.versions.value = [named]
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'That version is gone.'))
    await screen.restore('ver_named')
    expect(holder.editor.flush).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/versions/ver_named/restore', { method: 'POST', body: {} })
    expect(screen.versionError.value).toBe('That version is gone.')
    expect(holder.editor.doc).toEqual({ title: 'Old title' })
    expect(holder.editor.revision).toBe(4)
    expect(holder.editor.title).toBe('Old title')
    expect(screen.versions.value).toEqual([named])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.restore('ver_named')
    expect(screen.versionError.value).toBe('Could not restore that version.')
    expect(holder.editor.revision).toBe(4)
    expect(holder.editor.title).toBe('Old title')
    expect(screen.versions.value).toEqual([named])

    holder.editor.flush.mockRejectedValueOnce(new Error('offline'))
    await screen.restore('ver_live')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.versionError.value).toBe('Could not restore that version.')
    expect(holder.editor.revision).toBe(4)
    expect(holder.editor.title).toBe('Old title')
    expect(screen.versions.value).toEqual([named])
  })
})
