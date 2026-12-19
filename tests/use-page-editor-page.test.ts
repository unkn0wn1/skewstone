import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { blockCatalog, newSectionProps, setComponentDefaults, setPluginCatalog } from '../app/utils/block-fields'
import { usePageEditorPage, type PageEditorPagePayload } from '../app/composables/usePageEditorPage'
import type { PluginCatalogBlock } from '../shared/blocks/fields'
import type { FieldIssue } from '../shared/issues'
import { emptyPageDoc, type PageDoc } from '../shared/page'
import type { TemplateRules } from '../shared/templates'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const storage = {
  getItem: vi.fn<(key: string) => string | null>(() => null),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}

function useWindow(innerWidth = 1280) {
  vi.stubGlobal('window', { localStorage: storage, innerWidth })
}

const doc = emptyPageDoc('Home')
const rules: TemplateRules = {
  schemaVersion: 1,
  label: 'Page',
  allowedBlocks: ['RichText'],
  requiredBlocks: [],
  startingBlocks: [],
}
const sample: FieldIssue = { path: 'blocks.0.props.text', message: 'Sample text is standing in.' }

const noteBlock: PluginCatalogBlock = {
  type: 'acme/note',
  label: 'Acme note',
  category: 'Text',
  trust: 'Official',
  version: 1,
  sample: { text: 'Hi' },
  imageSlots: {},
  fields: [],
}

const fromServer = { takeOffline: false, delete: true, deleteHint: null, schedulePublish: true, scheduleUnpublish: false, cancelPublishSchedule: true, cancelUnpublishSchedule: true }
const afterQuiet = { takeOffline: true, delete: false, deleteHint: 'Take it offline first.', schedulePublish: true, scheduleUnpublish: true, cancelPublishSchedule: true, cancelUnpublishSchedule: true }
const stale = { takeOffline: false, delete: false, deleteHint: 'Keep this.', schedulePublish: false, scheduleUnpublish: false, cancelPublishSchedule: false, cancelUnpublishSchedule: false }

function payload(over: { page?: Partial<PageEditorPagePayload['page']>; doc?: PageDoc; revision?: number; rules?: TemplateRules | null; sampleContent?: FieldIssue[]; affordances?: PageEditorPagePayload['affordances'] } = {}): PageEditorPagePayload {
  return {
    page: {
      id: 'page_1',
      title: 'Home',
      path: '/home',
      slug: 'home',
      parentId: null,
      template: 'page',
      workflowState: 'draft',
      publishedVersionId: 'ver_live',
      draftVersionId: 'ver_draft',
      isSystem: false,
      ...over.page,
    },
    doc: over.doc ?? doc,
    revision: over.revision ?? 4,
    template: { key: 'page', label: 'Page', rules: 'rules' in over ? (over.rules ?? null) : rules },
    sampleContent: over.sampleContent ?? [sample],
    affordances: over.affordances ?? fromServer,
  }
}

function catalog(over: { blocks?: PluginCatalogBlock[]; defaults?: Record<string, Record<string, unknown>> } = {}) {
  return { blocks: over.blocks ?? [noteBlock], defaults: over.defaults }
}

function screenOf(id: () => string = () => 'page_1') {
  return usePageEditorPage(id)
}

beforeEach(() => {
  useWindow()
})

afterEach(() => {
  storage.getItem.mockClear()
  storage.setItem.mockClear()
  storage.removeItem.mockClear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  apiMock.mockReset()
  setPluginCatalog([])
  setComponentDefaults(undefined)
})

describe('usePageEditorPage', () => {
  it('loads the page and the plugin catalog', async () => {
    apiMock.mockResolvedValueOnce(payload()).mockResolvedValueOnce(catalog({ defaults: { Quote: { text: 'Site default' } } }))
    const screen = screenOf()
    expect(screen.loading.value).toBe(true)
    expect(screen.editor.value).toBeNull()
    expect(screen.error.value).toBe('')
    expect(screen.catalogWarning.value).toBe('')
    expect(screen.affordances.value).toBeNull()
    expect(screen.sampleContent.value).toEqual([])

    screen.error.value = 'Earlier problem.'
    screen.catalogWarning.value = 'Plugin sections could not be loaded.'
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/catalog')
    expect(screen.affordances.value).toEqual(fromServer)
    expect(screen.sampleContent.value).toEqual([sample])
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.catalogWarning.value).toBe('')
    const editor = screen.editor.value
    expect(editor?.pageId).toBe('page_1')
    expect(editor?.title).toBe('Home')
    expect(editor?.path).toBe('/home')
    expect(editor?.templateKey).toBe('page')
    expect(editor?.templateLabel).toBe('Page')
    expect(editor?.state).toBe('draft')
    expect(editor?.hasUnpublishedChanges).toBe(true)
    expect(editor?.revision).toBe(4)
    expect(editor?.meta).toEqual({ slug: 'home', parentId: null })
    expect(editor?.rules).toEqual(rules)
    expect(editor?.doc).toEqual(doc)
    expect(editor?.device).toBe('desktop')
    expect(storage.getItem).toHaveBeenCalledWith('sb:editor:page_1')
    expect(blockCatalog().some((block) => block.type === 'acme/note' && block.label === 'Acme note' && block.plugin)).toBe(true)
    expect(newSectionProps('Quote', { text: 'Sample', attribution: 'A volunteer' })).toEqual({ text: 'Site default', attribution: 'A volunteer' })
    editor?.dispose()
  })

  it('reads the id when it loads, so a later id is a different page', async () => {
    let id = 'page_1'
    const updated = emptyPageDoc('About')
    apiMock
      .mockResolvedValueOnce(payload())
      .mockResolvedValueOnce(catalog())
      .mockResolvedValueOnce(payload({ page: { id: 'page_2', title: 'About', path: '/about', slug: 'about' }, doc: updated, revision: 1, rules: null, sampleContent: [] }))
      .mockResolvedValueOnce(catalog({ blocks: [] }))
    const screen = screenOf(() => id)
    await screen.load()
    const first = screen.editor.value
    id = 'page_2'
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/pages/page_2')
    expect(apiMock).toHaveBeenNthCalledWith(4, '/plugins/catalog')
    expect(screen.editor.value).not.toBe(first)
    expect(screen.editor.value?.pageId).toBe('page_2')
    expect(screen.editor.value?.title).toBe('About')
    expect(screen.editor.value?.path).toBe('/about')
    expect(screen.editor.value?.revision).toBe(1)
    expect(screen.editor.value?.rules).toBeNull()
    expect(screen.editor.value?.doc).toEqual(updated)
    expect(screen.sampleContent.value).toEqual([])
    expect(screen.affordances.value).toEqual(fromServer)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    first?.dispose()
    screen.editor.value?.dispose()
  })

  it('stays loading until the page and the catalog return, and clears an earlier error while it waits', async () => {
    let resolvePage: (value: PageEditorPagePayload) => void = () => {}
    let resolveCatalog: (value: ReturnType<typeof catalog>) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolvePage = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveCatalog = resolve }))
    const screen = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.catalogWarning.value = 'Plugin sections could not be loaded.'
    screen.affordances.value = stale
    screen.sampleContent.value = [sample]

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    expect(screen.editor.value).toBeNull()
    expect(screen.affordances.value).toEqual(stale)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1')

    resolvePage(payload())
    await Promise.resolve()
    expect(screen.loading.value).toBe(true)
    expect(screen.editor.value).toBeNull()
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/catalog')

    resolveCatalog(catalog({ defaults: { Quote: { text: 'Site default' } } }))
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.catalogWarning.value).toBe('')
    expect(screen.affordances.value).toEqual(fromServer)
    expect(screen.sampleContent.value).toEqual([sample])
    expect(screen.editor.value?.pageId).toBe('page_1')
    screen.editor.value?.dispose()
  })

  it('keeps the page when the plugin catalog fails, and says so', async () => {
    apiMock.mockResolvedValueOnce(payload()).mockRejectedValueOnce(new ApiError(500, 'internal', 'Catalog is down.'))
    const screen = screenOf()
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/catalog')
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    expect(screen.error.value).toBe('')
    expect(screen.editor.value?.title).toBe('Home')
    expect(screen.affordances.value).toEqual(fromServer)
    expect(screen.loading.value).toBe(false)
    expect(blockCatalog().some((block) => block.plugin)).toBe(false)
    expect(newSectionProps('Quote', { text: 'Sample' })).toEqual({ text: 'Sample' })

    apiMock.mockResolvedValueOnce(payload()).mockResolvedValueOnce(catalog({ defaults: { Quote: { text: 'Site default' } } }))
    await screen.load()
    expect(screen.catalogWarning.value).toBe('')
    expect(blockCatalog().some((block) => block.type === 'acme/note' && block.plugin)).toBe(true)
    expect(newSectionProps('Quote', { text: 'Sample' })).toEqual({ text: 'Site default' })
    const kept = screen.editor.value

    apiMock.mockResolvedValueOnce(payload({ page: { title: 'Kept' } })).mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/plugins/catalog')
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    expect(screen.error.value).toBe('')
    expect(screen.editor.value?.title).toBe('Kept')
    expect(screen.editor.value).not.toBe(kept)
    expect(screen.loading.value).toBe(false)
    expect(blockCatalog().some((block) => block.type === 'acme/note' && block.plugin)).toBe(true)
    expect(newSectionProps('Quote', { text: 'Sample' })).toEqual({ text: 'Site default' })
    kept?.dispose()
    screen.editor.value?.dispose()
  })

  it('shows the server message when the page fails to open, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce(payload()).mockResolvedValueOnce(catalog())
    const screen = screenOf()
    await screen.load()
    expect(screen.affordances.value).toEqual(fromServer)
    screen.catalogWarning.value = 'Plugin sections could not be loaded.'
    const dispose = vi.spyOn(screen.editor.value!, 'dispose')

    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That page is gone.'))
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/pages/page_1')
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(screen.error.value).toBe('That page is gone.')
    expect(screen.editor.value).toBeNull()
    expect(screen.affordances.value).toEqual(fromServer)
    expect(screen.sampleContent.value).toEqual([sample])
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe("That page couldn't be opened.")
    expect(screen.editor.value).toBeNull()
    expect(screen.affordances.value).toEqual(fromServer)
    expect(screen.sampleContent.value).toEqual([sample])
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
    expect(apiMock).toHaveBeenLastCalledWith('/pages/page_1')
  })

  it('reloads quietly without the catalog, and leaves the open editor in place', async () => {
    apiMock.mockResolvedValueOnce(payload()).mockResolvedValueOnce(catalog())
    const screen = screenOf()
    await screen.load()
    const editor = screen.editor.value!
    editor.setDevice('tablet')
    editor.undoStack = [{ opIds: ['op_old'], ops: [{ op: 'set_meta', title: 'Old' }] }]
    editor.redoStack = [[{ op: 'set_meta', title: 'Redo' }]]
    editor.pending = [{ op: 'set_meta', title: 'Pending' }]
    screen.catalogWarning.value = 'Plugin sections could not be loaded.'
    screen.error.value = 'Shown above the editor.'
    screen.loading.value = false
    const updated = emptyPageDoc('Updated')
    const quietBody = payload({
      page: { title: 'Updated', path: '/updated', slug: 'updated', parentId: 'page_parent', workflowState: 'published', draftVersionId: 'ver_live', isSystem: true },
      doc: updated,
      revision: 9,
      affordances: afterQuiet,
    })
    Reflect.deleteProperty(quietBody, 'sampleContent')
    let resolvePage: (value: typeof quietBody) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePage = resolve }))

    const pending = screen.load({ quiet: true })
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('Shown above the editor.')
    expect(screen.editor.value).toBe(editor)
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenLastCalledWith('/pages/page_1')

    resolvePage(quietBody)
    await pending
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(screen.editor.value).toBe(editor)
    expect(editor.title).toBe('Updated')
    expect(editor.path).toBe('/updated')
    expect(editor.state).toBe('published')
    expect(editor.revision).toBe(9)
    expect(editor.doc).toEqual(updated)
    expect(editor.meta).toEqual({ slug: 'updated', parentId: 'page_parent' })
    expect(editor.hasUnpublishedChanges).toBe(false)
    expect(editor.templateKey).toBe('page')
    expect(editor.templateLabel).toBe('Page')
    expect(editor.rules).toEqual(rules)
    expect(editor.device).toBe('tablet')
    expect(editor.undoStack).toEqual([])
    expect(editor.redoStack).toEqual([])
    expect(editor.pending).toEqual([])
    expect(screen.affordances.value).toEqual(afterQuiet)
    expect(screen.sampleContent.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'The draft could not be read.'))
    await screen.load({ quiet: true })
    expect(screen.error.value).toBe('The draft could not be read.')
    expect(screen.editor.value).toBe(editor)
    expect(screen.loading.value).toBe(false)
    expect(screen.affordances.value).toEqual(afterQuiet)
    expect(editor.title).toBe('Updated')
    expect(editor.undoStack).toEqual([])
    expect(apiMock).toHaveBeenCalledTimes(4)
    expect(apiMock).toHaveBeenLastCalledWith('/pages/page_1')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load({ quiet: true })
    expect(screen.error.value).toBe("That page couldn't be opened.")
    expect(screen.editor.value).toBe(editor)
    expect(screen.loading.value).toBe(false)
    expect(screen.catalogWarning.value).toBe('Plugin sections could not be loaded.')
    editor.dispose()
  })

  it('treats a quiet reload with no editor as a full load', async () => {
    apiMock.mockResolvedValueOnce(payload({ rules: null })).mockResolvedValueOnce(catalog({ blocks: [] }))
    const screen = screenOf()
    screen.loading.value = false
    screen.catalogWarning.value = 'Plugin sections could not be loaded.'
    await screen.load({ quiet: true })
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/catalog')
    expect(screen.editor.value?.pageId).toBe('page_1')
    expect(screen.editor.value?.rules).toBeNull()
    expect(screen.catalogWarning.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    screen.editor.value?.dispose()
  })

  it('posts ops and undo for the loaded page, not the route id', async () => {
    apiMock.mockResolvedValueOnce(payload()).mockResolvedValueOnce(catalog({ blocks: [] }))
    const screen = screenOf(() => 'from-the-route')
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/from-the-route')
    expect(storage.getItem).toHaveBeenCalledWith('sb:editor:page_1')
    const editor = screen.editor.value!
    vi.useFakeTimers()
    editor.queue([{ op: 'set_meta', title: 'Winter appeal' }])
    expect(editor.title).toBe('Winter appeal')
    expect(apiMock).toHaveBeenCalledTimes(2)

    const saved = emptyPageDoc('Winter appeal')
    apiMock.mockResolvedValueOnce({ revision: 8, doc: saved, meta: { slug: 'winter', parentId: 'page_parent', path: '/winter' }, opIds: ['op_1'] })
    await vi.advanceTimersByTimeAsync(1000)
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenLastCalledWith('/gui/pages/ops', {
      method: 'POST',
      body: { page_id: 'page_1', base_revision: 4, ops: [{ op: 'set_meta', title: 'Winter appeal' }], reason: 'Autosaved in the page editor' },
    })
    expect(editor.revision).toBe(8)
    expect(editor.path).toBe('/winter')
    expect(editor.title).toBe('Winter appeal')
    expect(editor.doc).toEqual(saved)
    expect(editor.meta).toEqual({ slug: 'winter', parentId: 'page_parent' })
    expect(editor.undoStack.map((entry) => entry.opIds)).toEqual([['op_1']])

    apiMock.mockResolvedValueOnce({ revision: 7, doc, meta: { slug: 'home', parentId: null, path: '/home' }, opIds: [] })
    await editor.undo()
    expect(apiMock).toHaveBeenCalledTimes(4)
    expect(apiMock).toHaveBeenLastCalledWith('/gui/pages/undo', { method: 'POST', body: { page_id: 'page_1', op_id: 'op_1', reason: 'Undone in the page editor' } })
    expect(editor.revision).toBe(7)
    expect(editor.title).toBe('Home')
    expect(editor.path).toBe('/home')
    expect(editor.doc).toEqual(doc)
    expect(editor.meta).toEqual({ slug: 'home', parentId: null })
    expect(editor.undoStack).toEqual([])
    expect(editor.redoStack).toEqual([[{ op: 'set_meta', title: 'Winter appeal' }]])
    editor.dispose()
  })

  it('opens a narrow window as a phone, and a wider one as a desktop', async () => {
    useWindow(767)
    apiMock.mockResolvedValueOnce(payload()).mockResolvedValueOnce(catalog({ blocks: [] })).mockResolvedValueOnce(payload()).mockResolvedValueOnce(catalog({ blocks: [] }))
    const screen = screenOf()
    await screen.load()
    expect(screen.editor.value?.device).toBe('mobile')

    useWindow(768)
    await screen.load()
    expect(screen.editor.value?.device).toBe('desktop')
    expect(apiMock).toHaveBeenCalledTimes(4)
    screen.editor.value?.dispose()
  })
})
