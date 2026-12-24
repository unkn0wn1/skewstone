import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, effectScope } from 'vue'
import { ApiError, api } from '../app/utils/api'
import { blockCatalog, setPluginCatalog } from '../app/utils/block-fields'
import type { PluginCatalogBlock } from '../shared/blocks/fields'
import type { TemplateRules } from '../shared/templates'
import { useTemplateEditor, type TemplateRow } from '../app/composables/useTemplateEditor'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const rules: TemplateRules = {
  schemaVersion: 1,
  label: 'Campaign',
  allowedBlocks: ['RichText', 'Hero'],
  requiredBlocks: ['Hero'],
  startingBlocks: [{ type: 'Hero', props: { heading: 'Hello' } }],
}

const row: TemplateRow = {
  id: 'tpl_1',
  key: 'campaign',
  label: 'Campaign',
  workflowState: 'draft',
  draftVersionId: 'ver_d',
  publishedVersionId: 'ver_p',
}

function detail(over: { template?: Partial<TemplateRow>; doc?: TemplateRules; revision?: number; review?: { id: string } | null } = {}) {
  return {
    template: { ...row, ...over.template },
    doc: over.doc ?? rules,
    revision: over.revision ?? 4,
    review: over.review === undefined ? null : over.review,
  }
}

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

function screenOf(canEdit: () => unknown = () => true, askOverride: (message: string) => string | null = () => null, id: () => string = () => 'tpl_1') {
  const scope = effectScope()
  return scope.run(() => useTemplateEditor(id, canEdit, askOverride))!
}

function mountScreen(canEdit: () => unknown = () => true, askOverride: (message: string) => string | null = () => null, id: () => string = () => 'tpl_1') {
  let result!: ReturnType<typeof useTemplateEditor>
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
      result = useTemplateEditor(id, canEdit, askOverride)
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
  setPluginCatalog([])
})

describe('useTemplateEditor', () => {
  it('loads the page type and the plugin catalog', async () => {
    apiMock.mockResolvedValueOnce(detail({ review: { id: 'rev_1' } })).mockResolvedValueOnce({ blocks: [noteBlock] })
    const screen = screenOf()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.pack.value).toBeNull()
    expect(screen.doc.value).toBeNull()
    expect(screen.review.value).toBeNull()
    expect(screen.saveStatus.value).toBe('')
    expect(screen.submitting.value).toBe(false)
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.publishNotice.value).toBe('')
    expect(screen.hasChanges.value).toBe(false)

    screen.error.value = 'Earlier problem.'
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/templates/tpl_1')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/catalog')
    expect(screen.pack.value).toEqual({ ...row, id: 'tpl_1' })
    expect(screen.doc.value).toEqual(rules)
    expect(screen.review.value).toEqual({ id: 'rev_1' })
    expect(screen.hasChanges.value).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saveStatus.value).toBe('')
    expect(blockCatalog().some((block) => block.type === 'acme/note' && block.label === 'Acme note' && block.plugin)).toBe(true)
  })

  it('reads the id when it loads, so a later id is a different page type', async () => {
    let id = 'tpl_1'
    apiMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ blocks: [] }).mockResolvedValueOnce(detail({ template: { id: 'tpl_2', label: 'Story' } })).mockResolvedValueOnce({ blocks: [] })
    const screen = screenOf(() => true, () => null, () => id)
    await screen.load()
    id = 'tpl_2'
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/templates/tpl_1')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/templates/tpl_2')
    expect(screen.pack.value?.label).toBe('Story')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('keeps the page type when the plugin catalog fails, and says so', async () => {
    apiMock.mockResolvedValueOnce(detail()).mockRejectedValueOnce(new Error('catalog down'))
    const screen = screenOf()
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/templates/tpl_1')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/catalog')
    expect(screen.error.value).toBe('Plugin sections could not be loaded.')
    expect(screen.pack.value).toEqual(row)
    expect(screen.doc.value).toEqual(rules)
    expect(screen.loading.value).toBe(false)
    expect(blockCatalog().some((block) => block.plugin)).toBe(false)
  })

  it('shows the server message when the page type fails to load, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce(detail({ template: { label: 'Kept' } })).mockResolvedValueOnce({ blocks: [] })
    const screen = screenOf()
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Page types are down.')).mockRejectedValueOnce(new Error('catalog down'))
    await screen.load()
    expect(screen.error.value).toBe('Page types are down.')
    expect(screen.pack.value?.label).toBe('Kept')
    expect(screen.doc.value).toEqual(rules)
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load this page type.')
    expect(screen.pack.value?.label).toBe('Kept')
    expect(screen.loading.value).toBe(false)
  })

  it('reloads quietly without the catalog, and leaves the screen alone when that read fails', async () => {
    const screen = screenOf()
    screen.loading.value = true
    screen.error.value = 'Plugin sections could not be loaded.'
    screen.pack.value = row
    apiMock.mockResolvedValueOnce(detail({ doc: { ...rules, label: 'Quiet' }, revision: 9 }))
    await screen.load({ quiet: true })
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/templates/tpl_1')
    expect(screen.doc.value).toEqual({ ...rules, label: 'Quiet' })
    expect(screen.pack.value).toEqual(row)
    expect(screen.error.value).toBe('Plugin sections could not be loaded.')
    expect(screen.loading.value).toBe(true)

    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That page type is gone.'))
    await expect(screen.load({ quiet: true })).rejects.toThrow('That page type is gone.')
    expect(screen.error.value).toBe('Plugin sections could not be loaded.')
    expect(screen.loading.value).toBe(true)
    expect(screen.doc.value).toEqual({ ...rules, label: 'Quiet' })
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('does not save until editing is allowed and there is a draft waiting', async () => {
    vi.useFakeTimers()
    const blocked = screenOf(() => false)
    blocked.doc.value = rules
    blocked.error.value = 'keep'
    blocked.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(apiMock).not.toHaveBeenCalled()
    expect(blocked.saveStatus.value).toBe('')
    expect(blocked.error.value).toBe('keep')

    const screen = screenOf()
    screen.error.value = 'keep'
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.saveStatus.value).toBe('')
    expect(screen.error.value).toBe('keep')
  })

  it('posts the draft once the pause ends, then uses the revision the server returned', async () => {
    apiMock.mockResolvedValueOnce(detail({ template: { draftVersionId: 'ver_1', publishedVersionId: 'ver_1' } })).mockResolvedValueOnce({ blocks: [] })
    const screen = screenOf()
    await screen.load()
    expect(screen.hasChanges.value).toBe(false)
    vi.useFakeTimers()
    screen.doc.value = { ...rules, label: 'One' }
    screen.error.value = 'old'
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(200)
    expect(screen.saveStatus.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(2)
    const renamed = { ...rules, label: 'Renamed' }
    screen.doc.value = renamed
    let resolveSave: (value: { revision: number; doc: TemplateRules }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    screen.queueSave()
    const pending = vi.advanceTimersByTimeAsync(400)
    await vi.waitFor(() => expect(screen.saveStatus.value).toBe('saving'))
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenLastCalledWith('/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 4, ops: [{ op: 'replace', doc: renamed }] },
    })
    resolveSave({ revision: 5, doc: renamed })
    await pending
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.error.value).toBe('')
    expect(screen.doc.value).toEqual(renamed)
    expect(screen.pack.value?.label).toBe('Renamed')
    expect(screen.pack.value?.draftVersionId).toBe('ver_1')
    expect(screen.hasChanges.value).toBe(true)
    expect(screen.review.value).toBeNull()

    const again = { ...renamed, label: 'Again' }
    apiMock.mockResolvedValueOnce({ revision: 6, doc: again })
    screen.doc.value = again
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(apiMock).toHaveBeenLastCalledWith('/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 5, ops: [{ op: 'replace', doc: again }] },
    })
    expect(screen.pack.value?.label).toBe('Again')
    expect(screen.saveStatus.value).toBe('saved')
  })

  it('drops an open publish when the save says it was withdrawn', async () => {
    apiMock.mockResolvedValueOnce(detail({ review: { id: 'rev_1' }, template: { publishedVersionId: 'ver_p' } })).mockResolvedValueOnce({ blocks: [] })
    const screen = screenOf()
    await screen.load()
    vi.useFakeTimers()
    const next = { ...rules, label: 'Saved name' }
    apiMock.mockResolvedValueOnce({ revision: 5, doc: next, reviewWithdrawn: true })
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(screen.pack.value?.label).toBe('Saved name')
    expect(screen.pack.value?.workflowState).toBe('published')
    expect(screen.review.value).toBeNull()
    expect(screen.saveStatus.value).toBe('saved')

    apiMock.mockResolvedValueOnce(detail({ template: { publishedVersionId: null, workflowState: 'in_review' }, review: { id: 'rev_2' } })).mockResolvedValueOnce({ blocks: [] })
    await screen.load()
    apiMock.mockResolvedValueOnce({ revision: 6, doc: rules, reviewWithdrawn: true })
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(screen.pack.value?.workflowState).toBe('draft')
    expect(screen.review.value).toBeNull()
  })

  it('shows the server message when a save fails, the error text for a plain Error, and a plain line otherwise', async () => {
    apiMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ blocks: [] })
    const screen = screenOf()
    await screen.load()
    vi.useFakeTimers()
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'A page type needs a name.'))
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(apiMock).toHaveBeenLastCalledWith('/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 4, ops: [{ op: 'replace', doc: rules }] },
    })
    expect(screen.error.value).toBe('A page type needs a name.')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.doc.value).toEqual(rules)
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(screen.error.value).toBe('offline')
    expect(screen.saveStatus.value).toBe('error')

    apiMock.mockRejectedValueOnce('nope')
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(screen.error.value).toBe('Could not save this page type.')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.doc.value).toEqual(rules)
  })

  it('reloads after a conflict and keeps the failed-save mark', async () => {
    apiMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ blocks: [noteBlock] })
    const screen = screenOf()
    await screen.load()
    vi.useFakeTimers()
    const reloaded = detail({ doc: { ...rules, label: 'Theirs' }, revision: 9, template: { label: 'Theirs' } })
    apiMock
      .mockRejectedValueOnce(new ApiError(409, 'conflict', 'Someone else saved this page type.'))
      .mockResolvedValueOnce(reloaded)
      .mockResolvedValueOnce({ blocks: [] })
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 4, ops: [{ op: 'replace', doc: rules }] },
    })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/templates/tpl_1')
    expect(apiMock).toHaveBeenNthCalledWith(5, '/plugins/catalog')
    expect(screen.error.value).toBe('')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.doc.value).toEqual(reloaded.doc)
    expect(screen.pack.value?.label).toBe('Theirs')
    expect(screen.loading.value).toBe(false)
    expect(blockCatalog().some((block) => block.plugin)).toBe(false)
  })

  it('saves a queued edit before publishing, then reads the page type until it has settled', async () => {
    apiMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ blocks: [] })
    const screen = screenOf()
    await screen.load()
    vi.useFakeTimers()
    const renamed = { ...rules, label: 'Renamed' }
    screen.doc.value = renamed
    screen.queueSave()
    screen.showSubmit.value = true
    screen.submitNote.value = '  Ship it  '
    screen.error.value = 'old'
    screen.publishNotice.value = 'Still publishing. Refresh the page to see whether it went live.'
    const live: TemplateRow = { ...row, label: 'While publishing', workflowState: 'published', draftVersionId: 'ver_2', publishedVersionId: 'ver_2' }
    const settled = detail({ template: { ...live, label: 'Live campaign' }, doc: renamed, revision: 8 })
    apiMock
      .mockResolvedValueOnce({ revision: 5, doc: renamed })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ template: live })
      .mockResolvedValueOnce(settled)
    const pending = screen.onSubmit()
    expect(screen.submitting.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.publishNotice.value).toBe('')
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(3, '/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 4, ops: [{ op: 'replace', doc: renamed }] },
    })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/templates/tpl_1/publish', { method: 'POST', body: { note: 'Ship it' } })
    expect(apiMock).toHaveBeenNthCalledWith(5, '/templates/tpl_1')
    expect(apiMock).toHaveBeenNthCalledWith(6, '/templates/tpl_1')
    expect(apiMock).toHaveBeenCalledTimes(6)
    expect(screen.pack.value).toEqual(settled.template)
    expect(screen.doc.value).toEqual(renamed)
    expect(screen.hasChanges.value).toBe(false)
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.submitting.value).toBe(false)
    expect(screen.publishNotice.value).toBe('Live')
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)
  })

  it('asks before publishing past a check, and sends the trimmed reason', async () => {
    const ask = vi.fn(() => '  because we must  ')
    const screen = screenOf(() => true, ask)
    screen.pack.value = row
    screen.showSubmit.value = true
    screen.submitNote.value = '   '
    const settled = detail({ template: { ...row, workflowState: 'published', draftVersionId: 'ver_2', publishedVersionId: 'ver_2' } })
    apiMock
      .mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Fix these before publishing.'))
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ template: settled.template })
      .mockResolvedValueOnce(settled)
    await screen.onSubmit()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask).toHaveBeenCalledWith('Fix these before publishing.')
    expect(apiMock).toHaveBeenNthCalledWith(1, '/templates/tpl_1/publish', { method: 'POST', body: {} })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/templates/tpl_1/publish', { method: 'POST', body: { overrideReason: 'because we must' } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/templates/tpl_1')
    expect(apiMock).toHaveBeenNthCalledWith(4, '/templates/tpl_1')
    expect(screen.error.value).toBe('')
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.submitting.value).toBe(false)
    expect(screen.pack.value?.workflowState).toBe('published')
  })

  it('keeps the check message when the reason is missing or too short', async () => {
    const ask = vi.fn<(message: string) => string | null>()
    const screen = screenOf(() => true, ask)
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    ask.mockReturnValueOnce(null)
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Fix these before publishing.'))
    await screen.onSubmit()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/templates/tpl_1/publish', { method: 'POST', body: { note: 'Ship it' } })
    expect(screen.error.value).toBe('Fix these before publishing.')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(screen.submitting.value).toBe(false)

    ask.mockReturnValueOnce('nope')
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Fix these before publishing.'))
    await screen.onSubmit()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.error.value).toBe('Fix these before publishing.')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')

    ask.mockReturnValueOnce('  ab  ')
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Still blocked.'))
    await screen.onSubmit()
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(screen.error.value).toBe('Still blocked.')
    expect(ask).toHaveBeenLastCalledWith('Still blocked.')
  })

  it('shows the server message when publishing fails, and a plain line for anything else', async () => {
    const ask = vi.fn(() => 'because we must')
    const screen = screenOf(() => true, ask)
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    screen.pack.value = row
    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'A publish is already running.'))
    await screen.onSubmit()
    expect(ask).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.error.value).toBe('A publish is already running.')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(screen.submitting.value).toBe(false)
    expect(screen.pack.value).toEqual(row)

    apiMock
      .mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Fix these before publishing.'))
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Publish is down.'))
    await screen.onSubmit()
    expect(ask).toHaveBeenCalledWith('Fix these before publishing.')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/templates/tpl_1/publish', { method: 'POST', body: { note: 'Ship it', overrideReason: 'because we must' } })
    expect(screen.error.value).toBe('Publish is down.')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(apiMock).toHaveBeenCalledTimes(3)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.onSubmit()
    expect(screen.error.value).toBe('Could not publish this.')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(screen.submitting.value).toBe(false)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('reports a failed quiet reload as a publish failure', async () => {
    const screen = screenOf()
    screen.pack.value = row
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    apiMock
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ template: { ...row, workflowState: 'published', draftVersionId: 'ver_2', publishedVersionId: 'ver_2' } })
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Could not refresh.'))
    await screen.onSubmit()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/templates/tpl_1/publish', { method: 'POST', body: { note: 'Ship it' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/templates/tpl_1')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/templates/tpl_1')
    expect(screen.error.value).toBe('Could not refresh.')
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.submitting.value).toBe(false)
    expect(screen.loading.value).toBe(true)
    expect(screen.pack.value?.workflowState).toBe('published')
  })

  it('does not clobber newer local edits with a superseded save response, and runs a follow-up save with the updated revision', async () => {
    apiMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ blocks: [] })
    const screen = screenOf()
    await screen.load()
    apiMock.mockReset()
    vi.useFakeTimers()

    const first = { ...rules, label: 'First edit' }
    const second = { ...rules, label: 'Second edit' }
    let resolveFirst: (value: { revision: number; doc: TemplateRules }) => void = () => {}
    let resolveSecond: (value: { revision: number; doc: TemplateRules }) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveSecond = resolve }))

    screen.doc.value = first
    screen.queueSave()
    await vi.advanceTimersByTimeAsync(400)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 4, ops: [{ op: 'replace', doc: first }] },
    })

    // Local edit arrives while save #1 is in flight.
    screen.doc.value = second
    screen.queueSave()

    resolveFirst({ revision: 5, doc: first })
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2))
    // Must not clobber local edits or display saved prematurely.
    expect(screen.doc.value).toEqual(second)
    expect(screen.saveStatus.value).toBe('saving')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 5, ops: [{ op: 'replace', doc: second }] },
    })

    resolveSecond({ revision: 6, doc: second })
    await vi.waitFor(() => expect(screen.saveStatus.value).toBe('saved'))
    expect(screen.doc.value).toEqual(second)
    expect(screen.pack.value?.label).toBe('Second edit')
  })

  it('flushes pending edits on unmount', async () => {
    apiMock.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ blocks: [] })
    const mounted = mountScreen()
    await mounted.screen.load()
    apiMock.mockReset()
    vi.useFakeTimers()

    const next = { ...rules, label: 'Saved on unmount' }
    apiMock.mockResolvedValueOnce({ revision: 5, doc: next })
    mounted.screen.doc.value = next
    mounted.screen.queueSave()
    mounted.unmount()

    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(1))
    expect(apiMock).toHaveBeenCalledWith('/templates/tpl_1/ops', {
      method: 'POST',
      body: { baseRevision: 4, ops: [{ op: 'replace', doc: next }] },
    })
  })
})
