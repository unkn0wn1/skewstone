import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import {
  usePlugins,
  type PluginsCatalogueItem,
  type PluginsIssue,
  type PluginsProposal,
  type PluginsRow,
} from '../app/composables/usePlugins'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const fetchMock = vi.fn()

class InputEl {
  checked = false
}

const note: PluginsRow = {
  id: 'row_note',
  pluginId: 'note',
  name: 'Note',
  version: '1.0.0',
  trust: 'Official',
  permissions: ['content'],
  origins: [{ directive: 'img', origin: 'https://images.example' }],
  scripts: [],
  status: 'enabled',
  settings: [
    { key: 'on', type: 'boolean', value: true },
    { key: 'count', type: 'number', value: 0 },
    { key: 'title', type: 'string', value: null },
    { key: 'tone', type: 'enum', options: ['plain', 'bold'], value: 'plain' },
    { key: 'flag', type: 'boolean', value: 'yes' },
  ],
  blockTypes: ['note/Note'],
  css: '.note { color: red; }',
}

const bare: PluginsRow = {
  id: 'row_bare',
  pluginId: 'bare',
  name: 'Bare',
  version: '0.1.0',
  trust: 'Self-installed',
  permissions: [],
  origins: [],
  scripts: ['widget.js'],
  status: 'disabled',
  settings: [],
  blockTypes: [],
  css: '',
}

const proposal: PluginsProposal = {
  id: 'prop_1',
  agentLabel: 'Ada',
  pluginId: 'note',
  version: '1.0.0',
  trust: 'Self-installed',
  reason: 'Adds a note.',
}

const widget: PluginsCatalogueItem = {
  id: 'widget',
  version: '1.2.0',
  contentHash: 'abc123',
  core: '0.3.0',
  compatible: true,
  keyId: 'key_1',
}

function listed(over: { plugins?: PluginsRow[]; proposals?: PluginsProposal[]; leftovers?: { pluginId: string }[] } = {}) {
  return { plugins: over.plugins ?? [], proposals: over.proposals ?? [], leftovers: over.leftovers ?? [] }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function inputEvent(checked: boolean): Event {
  const target = new InputEl()
  target.checked = checked
  return { target } as unknown as Event
}

function sentForm(at = fetchMock.mock.calls.length - 1): FormData {
  const init = fetchMock.mock.calls[at]?.[1] as RequestInit | undefined
  expect(init).toEqual({
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
    body: expect.any(FormData),
  })
  return init?.body as FormData
}

afterEach(() => {
  vi.unstubAllGlobals()
  apiMock.mockReset()
  fetchMock.mockReset()
})

describe('usePlugins', () => {
  it('starts empty and loads plugins, proposals, leftovers and drafts', async () => {
    const screen = usePlugins()
    expect(screen.loading.value).toBe(true)
    expect(screen.busy.value).toBe(false)
    expect(screen.loadError.value).toBe('')
    expect(screen.notice.value).toBe('')
    expect(screen.plugins.value).toEqual([])
    expect(screen.proposals.value).toEqual([])
    expect(screen.leftovers.value).toEqual([])
    expect(screen.catalogue.value).toEqual([])
    expect(screen.catalogueLoading.value).toBe(false)
    expect(screen.adminConfirmsOrigins.value).toBe(true)
    expect(screen.choiceSaving.value).toBe(false)
    expect(screen.formKey.value).toBe(0)
    expect(screen.trustHold.value).toBeNull()
    expect(screen.originHold.value).toBeNull()

    let resolveLoad: (value: ReturnType<typeof listed>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.loadError.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/plugins')

    resolveLoad(listed({ plugins: [note, bare], proposals: [proposal], leftovers: [{ pluginId: 'old' }] }))
    await pending
    expect(screen.plugins.value).toEqual([note, bare])
    expect(screen.proposals.value).toEqual([proposal])
    expect(screen.leftovers.value).toEqual([{ pluginId: 'old' }])
    expect(screen.drafts[note.id]).toEqual({ on: true, count: '0', title: '', tone: 'plain', flag: false })
    expect(screen.cssDrafts[note.id]).toBe('.note { color: red; }')
    expect(screen.drafts[bare.id]).toEqual({})
    expect(screen.cssDrafts[bare.id]).toBe('')
    expect(screen.textValue(note.id, 'count')).toBe('0')
    expect(screen.textValue(note.id, 'on')).toBe('')
    expect(screen.checked(note.id, 'on')).toBe(true)
    expect(screen.checked(note.id, 'flag')).toBe(false)
    expect(screen.checked(note.id, 'missing')).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.loadError.value).toBe('')
  })

  it('replaces drafts on the next load, and keeps them when the load fails', async () => {
    apiMock.mockResolvedValueOnce(listed({ plugins: [note], proposals: [proposal], leftovers: [{ pluginId: 'old' }] }))
    const screen = usePlugins()
    await screen.load()
    screen.drafts[note.id]!.title = 'typed'
    screen.cssDrafts[note.id] = 'edited'
    screen.notice.value = 'Saved.'
    screen.loadError.value = 'Earlier problem.'

    apiMock.mockResolvedValueOnce(listed({ plugins: [bare] }))
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/plugins')
    expect(screen.plugins.value).toEqual([bare])
    expect(screen.proposals.value).toEqual([])
    expect(screen.leftovers.value).toEqual([])
    expect(screen.drafts[note.id]).toBeUndefined()
    expect(screen.cssDrafts[note.id]).toBeUndefined()
    expect(screen.drafts[bare.id]).toEqual({})
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.loadError.value).toBe('')
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    await screen.load()
    expect(screen.loadError.value).toBe('Sign in again.')
    expect(screen.plugins.value).toEqual([bare])
    expect(screen.drafts[bare.id]).toEqual({})
    expect(screen.loading.value).toBe(false)
    expect(screen.notice.value).toBe('Saved.')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.loadError.value).toBe('Could not load plugins.')
    expect(screen.plugins.value).toEqual([bare])
    expect(screen.loading.value).toBe(false)
  })

  it('loads the repository, and shows field errors, the server message, or a plain line', async () => {
    const screen = usePlugins()
    screen.catalogue.value = [widget]
    screen.notice.value = 'keep'
    let resolveList: (value: { repo: string; plugins: PluginsCatalogueItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const pending = screen.loadCatalogue()
    expect(screen.catalogueLoading.value).toBe(true)
    expect(screen.catalogueErrors.value).toEqual([])
    expect(screen.catalogue.value).toEqual([widget])
    expect(apiMock).toHaveBeenCalledWith('/plugins/repository')
    resolveList({ repo: 'https://plugins.example', plugins: [widget] })
    await pending
    expect(screen.catalogue.value).toEqual([widget])
    expect(screen.catalogueErrors.value).toEqual([])
    expect(screen.catalogueLoading.value).toBe(false)
    expect(screen.notice.value).toBe('keep')

    const fields: PluginsIssue[] = [{ path: 'repo', message: 'Use https.' }]
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That repository was rejected.', {
      fields: [fields[0], null, { path: 1, message: 'no' }, { path: 'other', message: 'Also bad.' }, 'nope'],
    }))
    await screen.loadCatalogue()
    expect(screen.catalogue.value).toEqual([])
    expect(screen.catalogueErrors.value).toEqual([fields[0], { path: 'other', message: 'Also bad.' }])
    expect(screen.catalogueLoading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Repository is down.', { fields: [] }))
    await screen.loadCatalogue()
    expect(screen.catalogueErrors.value).toEqual([{ path: '(error)', message: 'Repository is down.' }])
    expect(screen.catalogue.value).toEqual([])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadCatalogue()
    expect(screen.catalogueErrors.value).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(screen.catalogueLoading.value).toBe(false)
  })

  it('reads the admin confirm choice, and leaves a previous load error in place on success', async () => {
    const screen = usePlugins()
    screen.loading.value = false
    screen.loadError.value = 'Plugins failed earlier.'
    screen.adminConfirmsOrigins.value = true
    apiMock.mockResolvedValueOnce({ settings: { choices: { plugins: { adminConfirmsOrigins: false } } } })
    await screen.loadChoices()
    expect(apiMock).toHaveBeenCalledWith('/settings')
    expect(screen.adminConfirmsOrigins.value).toBe(false)
    expect(screen.loadError.value).toBe('Plugins failed earlier.')
    expect(screen.loading.value).toBe(false)
    expect(screen.choiceSaving.value).toBe(false)

    apiMock.mockResolvedValueOnce({ settings: { choices: {} } })
    await screen.loadChoices()
    expect(screen.adminConfirmsOrigins.value).toBe(true)

    apiMock.mockResolvedValueOnce({ settings: {} })
    screen.adminConfirmsOrigins.value = false
    await screen.loadChoices()
    expect(screen.adminConfirmsOrigins.value).toBe(true)

    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Editors cannot change this.'))
    screen.adminConfirmsOrigins.value = false
    await screen.loadChoices()
    expect(screen.loadError.value).toBe('Editors cannot change this.')
    expect(screen.adminConfirmsOrigins.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadChoices()
    expect(screen.loadError.value).toBe('Could not load settings.')
    expect(screen.adminConfirmsOrigins.value).toBe(false)
  })

  it('patches the admin confirm choice, and reverts it when the save fails', async () => {
    vi.stubGlobal('HTMLInputElement', InputEl)
    const screen = usePlugins()
    screen.notice.value = 'Old note.'
    screen.formErrors.value = [{ path: 'archive', message: 'Choose a .tar.gz file.' }]
    screen.busy.value = false
    await screen.onChoice({ target: {} } as Event)
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.adminConfirmsOrigins.value).toBe(true)
    expect(screen.notice.value).toBe('Old note.')
    expect(screen.choiceSaving.value).toBe(false)

    let resolveSave: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const pending = screen.onChoice(inputEvent(false))
    expect(screen.adminConfirmsOrigins.value).toBe(false)
    expect(screen.choiceSaving.value).toBe(true)
    expect(screen.notice.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.formErrors.value).toEqual([{ path: 'archive', message: 'Choose a .tar.gz file.' }])
    expect(apiMock).toHaveBeenCalledWith('/settings', { method: 'PATCH', body: { choices: { plugins: { adminConfirmsOrigins: false } } } })
    resolveSave({})
    await pending
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.adminConfirmsOrigins.value).toBe(false)
    expect(screen.choiceSaving.value).toBe(false)
    expect(screen.formErrors.value).toEqual([{ path: 'archive', message: 'Choose a .tar.gz file.' }])

    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Not allowed.', { fields: [{ path: 'choices', message: 'Pick a boolean.' }] }))
    await screen.onChoice(inputEvent(true))
    expect(apiMock).toHaveBeenLastCalledWith('/settings', { method: 'PATCH', body: { choices: { plugins: { adminConfirmsOrigins: true } } } })
    expect(screen.adminConfirmsOrigins.value).toBe(false)
    expect(screen.notice.value).toBe('')
    expect(screen.formErrors.value).toEqual([{ path: 'choices', message: 'Pick a boolean.' }])
    expect(screen.choiceSaving.value).toBe(false)

    screen.notice.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.onChoice(inputEvent(true))
    expect(screen.adminConfirmsOrigins.value).toBe(false)
    expect(screen.formErrors.value).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(screen.notice.value).toBe('')
    expect(screen.choiceSaving.value).toBe(false)
  })

  it('installs from the repository, holds a confirm, and reloads', async () => {
    const screen = usePlugins()
    screen.loading.value = false
    screen.notice.value = 'Old note.'
    screen.installErrors.value = [{ path: 'id', message: 'Earlier.' }]
    let resolveInstall: (value: Record<string, unknown>) => void = () => {}
    let resolveLoad: (value: ReturnType<typeof listed>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveInstall = resolve }))
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.installFromRepo(widget)
    expect(screen.busy.value).toBe(true)
    expect(screen.installErrors.value).toEqual([])
    expect(screen.notice.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/plugins/repository/install', { method: 'POST', body: { id: 'widget', version: '1.2.0' } })

    resolveInstall({
      status: 'needs_trust',
      needsOriginConfirm: 'yes',
      origins: [{ directive: 'script', origin: 'https://js.example' }, { directive: 1, origin: 'https://no.example' }, null],
      scripts: ['app.js', 4],
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(screen.trustHold.value).toEqual({
      source: 'repo',
      repoItem: widget,
      origins: [{ directive: 'script', origin: 'https://js.example' }],
      scripts: ['app.js'],
      needsOriginConfirm: false,
    })
    expect(screen.originHold.value).toBeNull()
    expect(screen.notice.value).toBe('')
    expect(screen.loading.value).toBe(true)
    expect(screen.busy.value).toBe(true)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins')
    resolveLoad(listed({ plugins: [note] }))
    await pending
    expect(screen.plugins.value).toEqual([note])
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.trustHold.value?.repoItem).toEqual(widget)

    apiMock.mockResolvedValueOnce({ status: 'needs_origin_confirm', origins: 'nope', scripts: 'nope', needsOriginConfirm: true }).mockResolvedValueOnce(listed())
    await screen.installFromRepo(widget, { trustScripts: true, confirmOrigins: true })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/plugins/repository/install', {
      method: 'POST',
      body: { id: 'widget', version: '1.2.0', trustScripts: true, confirmOrigins: true },
    })
    expect(screen.originHold.value).toEqual({ source: 'repo', repoItem: widget, origins: [], scripts: [], needsOriginConfirm: true })
    expect(screen.trustHold.value).toBeNull()
    expect(screen.notice.value).toBe('')

    apiMock.mockResolvedValueOnce({ status: 'needs_owner' }).mockResolvedValueOnce(listed())
    await screen.installFromRepo(widget, { confirmOrigins: true })
    expect(apiMock).toHaveBeenNthCalledWith(5, '/plugins/repository/install', {
      method: 'POST',
      body: { id: 'widget', version: '1.2.0', confirmOrigins: true },
    })
    expect(screen.notice.value).toBe('Installed. An owner has to approve this plugin before it can load those addresses.')
    expect(screen.trustHold.value).toBeNull()
    expect(screen.originHold.value).toBeNull()

    apiMock.mockResolvedValueOnce({ status: 'enabled' }).mockRejectedValueOnce(new Error('offline'))
    await screen.installFromRepo(widget, { trustScripts: false })
    expect(apiMock).toHaveBeenNthCalledWith(7, '/plugins/repository/install', { method: 'POST', body: { id: 'widget', version: '1.2.0' } })
    expect(screen.notice.value).toBe('Installed and turned on.')
    expect(screen.loadError.value).toBe('Could not load plugins.')
    expect(screen.installErrors.value).toEqual([])
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('shows install errors and does not reload when the repository refuses', async () => {
    const screen = usePlugins()
    screen.plugins.value = [note]
    screen.notice.value = 'Old note.'
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'No such plugin.', { fields: 'bad' }))
    await screen.installFromRepo(widget)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.installErrors.value).toEqual([{ path: '(error)', message: 'No such plugin.' }])
    expect(screen.notice.value).toBe('')
    expect(screen.plugins.value).toEqual([note])
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.installFromRepo(widget)
    expect(screen.installErrors.value).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.plugins.value).toEqual([note])
  })

  it('posts the archive as form data, keeps the file while a confirm is open, and clears it once the install finishes', async () => {
    vi.stubGlobal('fetch', fetchMock)
    const screen = usePlugins()
    const archive = new File(['tar'], 'note.tar.gz', { type: 'application/gzip' })
    const signature = new File(['sig'], 'note.sig')
    screen.notice.value = 'Old note.'
    screen.formKey.value = 4
    await screen.addPlugin()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.formErrors.value).toEqual([{ path: 'archive', message: 'Choose a .tar.gz file.' }])
    expect(screen.notice.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.formKey.value).toBe(4)

    screen.archiveFile.value = archive
    screen.signatureFile.value = signature
    screen.formErrors.value = [{ path: 'archive', message: 'Choose a .tar.gz file.' }]
    let resolveUpload: (value: Response) => void = () => {}
    let resolveLoad: (value: ReturnType<typeof listed>) => void = () => {}
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { resolveUpload = resolve }))
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.addPlugin({ trustScripts: true, confirmOrigins: true })
    expect(screen.busy.value).toBe(true)
    expect(screen.formErrors.value).toEqual([])
    expect(screen.notice.value).toBe('')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/plugins')
    expect(Array.from(sentForm().entries())).toEqual([
      ['archive', archive],
      ['signature', signature],
      ['trustScripts', 'true'],
      ['confirmOrigins', 'true'],
    ])
    resolveUpload(jsonResponse({
      status: 'needs_trust',
      needsOriginConfirm: true,
      origins: [{ directive: 'connect', origin: 'https://api.example' }],
      scripts: ['run.js'],
    }))
    await vi.waitUntil(() => screen.trustHold.value !== null)
    expect(screen.trustHold.value).toEqual({
      source: 'file',
      repoItem: undefined,
      origins: [{ directive: 'connect', origin: 'https://api.example' }],
      scripts: ['run.js'],
      needsOriginConfirm: true,
    })
    expect(screen.archiveFile.value).toBe(archive)
    expect(screen.signatureFile.value).toBe(signature)
    expect(screen.formKey.value).toBe(4)
    expect(screen.busy.value).toBe(true)
    expect(apiMock).toHaveBeenCalledWith('/plugins')
    resolveLoad(listed({ plugins: [note] }))
    await pending
    expect(screen.plugins.value).toEqual([note])
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.archiveFile.value).toBe(archive)

    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'enabled' }))
    apiMock.mockResolvedValueOnce(listed())
    await screen.addPlugin()
    expect(Array.from(sentForm().entries())).toEqual([
      ['archive', archive],
      ['signature', signature],
    ])
    expect(screen.notice.value).toBe('Installed and turned on.')
    expect(screen.archiveFile.value).toBeNull()
    expect(screen.signatureFile.value).toBeNull()
    expect(screen.formKey.value).toBe(5)
    expect(screen.trustHold.value).toBeNull()
    expect(screen.busy.value).toBe(false)
  })

  it('shows the upload error from the server, a rejection line when it sends none, and a plain line when the request fails', async () => {
    vi.stubGlobal('fetch', fetchMock)
    const screen = usePlugins()
    const archive = new File(['tar'], 'note.tar.gz')
    screen.archiveFile.value = archive
    screen.formKey.value = 2
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: { code: 'invalid', message: 'Rejected.', fields: [{ path: 'archive', message: 'Not a plugin archive.' }, { path: 'no' }] } }, 422))
    await screen.addPlugin()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.formErrors.value).toEqual([{ path: 'archive', message: 'Not a plugin archive.' }])
    expect(screen.archiveFile.value).toBe(archive)
    expect(screen.formKey.value).toBe(2)
    expect(screen.notice.value).toBe('')
    expect(screen.busy.value).toBe(false)

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: { code: 'internal' } }, 500))
    await screen.addPlugin()
    expect(screen.formErrors.value).toEqual([{ path: '(error)', message: 'The plugin was rejected.' }])
    expect(screen.archiveFile.value).toBe(archive)

    fetchMock.mockResolvedValueOnce(new Response('not-json', { status: 400 }))
    await screen.addPlugin()
    expect(screen.formErrors.value).toEqual([{ path: '(error)', message: 'The plugin was rejected.' }])

    fetchMock.mockResolvedValueOnce(new Response('not-json', { status: 200 }))
    apiMock.mockResolvedValueOnce(listed())
    await screen.addPlugin()
    expect(screen.notice.value).toBe('Installed and turned on.')
    expect(screen.formErrors.value).toEqual([])
    expect(screen.archiveFile.value).toBeNull()
    expect(screen.formKey.value).toBe(3)

    screen.archiveFile.value = archive
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    await screen.addPlugin()
    expect(screen.formErrors.value).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(screen.archiveFile.value).toBe(archive)
    expect(screen.formKey.value).toBe(3)
    expect(screen.busy.value).toBe(false)
  })

  it('enables, disables, approves, rejects and uninstalls, then reloads', async () => {
    const screen = usePlugins()
    screen.loading.value = false
    screen.plugins.value = [note]
    screen.cardErrors.value = { row_note: [{ path: 'status', message: 'Earlier.' }], other: [{ path: 'keep', message: 'Stay.' }] }
    screen.notice.value = 'Old note.'
    let resolveAction: (value: unknown) => void = () => {}
    let resolveLoad: (value: ReturnType<typeof listed>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveAction = resolve }))
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.run('row_note', 'disable')
    expect(screen.busy.value).toBe(true)
    expect(screen.notice.value).toBe('')
    expect(screen.cardErrors.value.row_note).toEqual([])
    expect(screen.cardErrors.value.other).toEqual([{ path: 'keep', message: 'Stay.' }])
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledWith('/plugins/row_note/disable', { method: 'POST' })
    resolveAction({})
    await Promise.resolve()
    await Promise.resolve()
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.busy.value).toBe(true)
    expect(screen.loading.value).toBe(true)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins')
    resolveLoad(listed({ plugins: [{ ...note, status: 'disabled' }] }))
    await pending
    expect(screen.plugins.value).toEqual([{ ...note, status: 'disabled' }])
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.cardErrors.value.other).toEqual([{ path: 'keep', message: 'Stay.' }])

    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.run('row_note', 'enable')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/plugins/row_note/enable', { method: 'POST' })
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.run('prop_1', 'approve')
    expect(apiMock).toHaveBeenNthCalledWith(5, '/plugins/prop_1/approve', { method: 'POST' })
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.run('prop_1', 'reject')
    expect(apiMock).toHaveBeenNthCalledWith(7, '/plugins/prop_1/reject', { method: 'POST' })
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.run('row_note', 'uninstall')
    expect(apiMock).toHaveBeenNthCalledWith(9, '/plugins/row_note', { method: 'DELETE' })
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message on a card when an action fails, and a plain line otherwise', async () => {
    const screen = usePlugins()
    screen.plugins.value = [note]
    screen.notice.value = 'Saved.'
    screen.cardErrors.value = { other: [{ path: 'keep', message: 'Stay.' }] }
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'It is already off.', { fields: [{ path: 'status', message: 'Already off.' }] }))
    await screen.run('row_note', 'disable')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.cardErrors.value.row_note).toEqual([{ path: 'status', message: 'Already off.' }])
    expect(screen.cardErrors.value.other).toEqual([{ path: 'keep', message: 'Stay.' }])
    expect(screen.notice.value).toBe('')
    expect(screen.plugins.value).toEqual([note])
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.run('row_note', 'enable')
    expect(screen.cardErrors.value.row_note).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(screen.notice.value).toBe('')
    expect(screen.plugins.value).toEqual([note])
    expect(screen.busy.value).toBe(false)
  })

  it('saves settings from the drafts, and sends null for an empty number', async () => {
    apiMock.mockResolvedValueOnce(listed({ plugins: [note] }))
    const screen = usePlugins()
    await screen.load()
    const draft = screen.drafts[note.id]
    if (!draft) throw new Error('missing draft')
    draft.on = false
    draft.count = '  12  '
    draft.title = 'Hello'
    draft.tone = 'bold'
    screen.cssDrafts[note.id] = 'leave this'
    screen.cardErrors.value = { row_note: [{ path: 'title', message: 'Earlier.' }] }
    screen.notice.value = 'Old note.'
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed({ plugins: [note] }))
    await screen.saveSettings(note)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/row_note/settings', {
      method: 'PUT',
      body: { settings: { on: false, count: 12, title: 'Hello', tone: 'bold', flag: false } },
    })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/plugins')
    expect(screen.notice.value).toBe('Settings saved.')
    expect(screen.cardErrors.value.row_note).toEqual([])
    expect(screen.busy.value).toBe(false)
    expect(screen.drafts[note.id]).toEqual({ on: true, count: '0', title: '', tone: 'plain', flag: false })

    const again = screen.drafts[note.id]
    if (!again) throw new Error('missing draft')
    again.count = '   '
    again.title = ''
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed({ plugins: [note] }))
    await screen.saveSettings(note)
    expect(apiMock).toHaveBeenNthCalledWith(4, '/plugins/row_note/settings', {
      method: 'PUT',
      body: { settings: { on: true, count: null, title: '', tone: 'plain', flag: false } },
    })

    const live = screen.drafts[note.id]
    if (!live) throw new Error('missing draft')
    live.title = 'kept'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Too long.', { fields: [{ path: 'title', message: 'Too long.' }] }))
    await screen.saveSettings(note)
    expect(screen.cardErrors.value.row_note).toEqual([{ path: 'title', message: 'Too long.' }])
    expect(screen.notice.value).toBe('')
    expect(screen.drafts[note.id]?.title).toBe('kept')
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.saveSettings(note)
    expect(screen.cardErrors.value.row_note).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(screen.drafts[note.id]?.title).toBe('kept')
    expect(apiMock).toHaveBeenCalledTimes(7)
  })

  it('sends an image, a link and a list, and null when a logo or link is cleared', async () => {
    const logo = 'med_00000000000000000000000001'
    const badges: PluginsRow = {
      ...note,
      id: 'row_badges',
      settings: [
        { key: 'logo', type: 'image', value: { media: logo, alt: 'Gift Aid' } },
        { key: 'more', type: 'link', value: { label: 'Read', href: '/read' } },
        {
          key: 'badges',
          type: 'list',
          max: 4,
          item: [
            { key: 'logo', type: 'image' },
            { key: 'name', type: 'string' },
            { key: 'more', type: 'link' },
          ],
          value: [{ logo: { media: logo, alt: 'Gift Aid' }, name: 'Gift Aid', more: { label: 'Gift Aid', href: '/gift-aid' } }],
        },
      ],
    }
    apiMock.mockResolvedValueOnce(listed({ plugins: [badges] }))
    const screen = usePlugins()
    await screen.load()
    expect(screen.drafts[badges.id]?.logo).toEqual({ media: logo, alt: 'Gift Aid' })
    const draft = screen.drafts[badges.id]
    if (!draft || !Array.isArray(draft.badges)) throw new Error('missing draft')
    draft.logo = { media: '', alt: '' }
    draft.more = { label: '', href: '' }
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed({ plugins: [badges] }))
    await screen.saveSettings(badges)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins/row_badges/settings', {
      method: 'PUT',
      body: {
        settings: {
          logo: null,
          more: null,
          badges: [{ logo: { media: logo, alt: 'Gift Aid' }, name: 'Gift Aid', more: { label: 'Gift Aid', href: '/gift-aid' } }],
        },
      },
    })
  })

  it('saves plugin css, including an empty sheet', async () => {
    const screen = usePlugins()
    screen.loading.value = false
    screen.cssDrafts[note.id] = ' .note { color: blue; } '
    screen.notice.value = 'Old note.'
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed({ plugins: [note] }))
    await screen.saveCss(note)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/plugins/row_note/css', { method: 'PUT', body: { css: ' .note { color: blue; } ' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins')
    expect(screen.notice.value).toBe('Plugin CSS saved.')
    expect(screen.busy.value).toBe(false)
    expect(screen.cssDrafts[note.id]).toBe('.note { color: red; }')

    delete screen.cssDrafts[note.id]
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.saveCss(note)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/plugins/row_note/css', { method: 'PUT', body: { css: '' } })

    screen.cssDrafts[note.id] = 'kept'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Bad css.', { fields: [{ path: 'css', message: 'Remove the import.' }] }))
    await screen.saveCss(note)
    expect(screen.cardErrors.value[note.id]).toEqual([{ path: 'css', message: 'Remove the import.' }])
    expect(screen.notice.value).toBe('')
    expect(screen.cssDrafts[note.id]).toBe('kept')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.saveCss(note)
    expect(screen.cardErrors.value[note.id]).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(screen.cssDrafts[note.id]).toBe('kept')
    expect(screen.busy.value).toBe(false)
  })

  it('removes plugin data when the phrase matches what was typed, and keeps the phrase when it fails', async () => {
    const screen = usePlugins()
    screen.loading.value = false
    screen.confirmPhrase[note.pluginId] = 'remove plugin data'
    screen.notice.value = 'Old note.'
    screen.cardErrors.value = { row_note: [{ path: 'confirm', message: 'Earlier.' }] }
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.removeData(note.pluginId, note.id)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/plugins/note/remove-data', { method: 'POST', body: { confirm: 'remove plugin data' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/plugins')
    expect(screen.confirmPhrase[note.pluginId]).toBe('')
    expect(screen.notice.value).toBe('Plugin data removed. The activity log keeps a copy.')
    expect(screen.cardErrors.value.row_note).toEqual([])
    expect(screen.busy.value).toBe(false)

    screen.confirmPhrase.old = 'remove plugin data'
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.removeData('old', 'old')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/plugins/old/remove-data', { method: 'POST', body: { confirm: 'remove plugin data' } })
    expect(screen.confirmPhrase.old).toBe('')

    screen.confirmPhrase[note.pluginId] = 'remove plugin data'
    apiMock.mockRejectedValueOnce(new ApiError(400, 'invalid', 'Type the phrase.', { fields: [{ path: 'confirm', message: 'Type the phrase.' }] }))
    await screen.removeData(note.pluginId, note.id)
    expect(apiMock).toHaveBeenCalledTimes(5)
    expect(screen.confirmPhrase[note.pluginId]).toBe('remove plugin data')
    expect(screen.cardErrors.value.row_note).toEqual([{ path: 'confirm', message: 'Type the phrase.' }])
    expect(screen.notice.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.removeData(note.pluginId, note.id)
    expect(screen.cardErrors.value.row_note).toEqual([{ path: '(error)', message: 'Something went wrong.' }])
    expect(screen.confirmPhrase[note.pluginId]).toBe('remove plugin data')
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(listed())
    await screen.removeData('missing', 'missing')
    expect(apiMock).toHaveBeenLastCalledWith('/plugins')
    expect(apiMock).toHaveBeenNthCalledWith(7, '/plugins/missing/remove-data', { method: 'POST', body: { confirm: '' } })
  })

  it('confirms a trusted repository install with the flags the hold asked for', async () => {
    const screen = usePlugins()
    await screen.confirmTrust()
    await screen.confirmOrigins()
    expect(apiMock).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce({ status: 'needs_trust', needsOriginConfirm: true, origins: [], scripts: [] }).mockResolvedValueOnce(listed())
    await screen.installFromRepo(widget)
    apiMock.mockResolvedValueOnce({ status: 'enabled' }).mockResolvedValueOnce(listed({ plugins: [note] }))
    await screen.confirmTrust()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/plugins/repository/install', {
      method: 'POST',
      body: { id: 'widget', version: '1.2.0', trustScripts: true, confirmOrigins: true },
    })
    expect(screen.notice.value).toBe('Installed and turned on.')
    expect(screen.plugins.value).toEqual([note])
    expect(screen.trustHold.value).toBeNull()

    apiMock.mockResolvedValueOnce({ status: 'needs_trust', needsOriginConfirm: false }).mockResolvedValueOnce(listed())
    await screen.installFromRepo(widget)
    apiMock.mockResolvedValueOnce({ status: 'needs_origin_confirm', origins: [{ directive: 'img', origin: 'https://images.example' }] }).mockResolvedValueOnce(listed())
    await screen.confirmTrust()
    expect(apiMock).toHaveBeenNthCalledWith(7, '/plugins/repository/install', {
      method: 'POST',
      body: { id: 'widget', version: '1.2.0', trustScripts: true },
    })
    expect(screen.originHold.value?.origins).toEqual([{ directive: 'img', origin: 'https://images.example' }])

    apiMock.mockResolvedValueOnce({ status: 'enabled' }).mockResolvedValueOnce(listed())
    await screen.confirmOrigins()
    expect(apiMock).toHaveBeenNthCalledWith(9, '/plugins/repository/install', {
      method: 'POST',
      body: { id: 'widget', version: '1.2.0', confirmOrigins: true },
    })
    expect(screen.notice.value).toBe('Installed and turned on.')
    expect(screen.originHold.value).toBeNull()
  })

  it('confirms a file install by posting the same archive with the extra fields', async () => {
    vi.stubGlobal('fetch', fetchMock)
    const screen = usePlugins()
    const archive = new File(['tar'], 'note.tar.gz')
    screen.archiveFile.value = archive
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'needs_trust', needsOriginConfirm: true, scripts: ['run.js'] }))
    apiMock.mockResolvedValueOnce(listed())
    await screen.addPlugin()
    expect(screen.trustHold.value?.source).toBe('file')
    expect(screen.trustHold.value?.needsOriginConfirm).toBe(true)

    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'needs_origin_confirm', origins: [{ directive: 'font', origin: 'https://fonts.example' }] }))
    apiMock.mockResolvedValueOnce(listed())
    await screen.confirmTrust()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(Array.from(sentForm().entries())).toEqual([
      ['archive', archive],
      ['trustScripts', 'true'],
      ['confirmOrigins', 'true'],
    ])
    expect(screen.originHold.value?.source).toBe('file')
    expect(screen.archiveFile.value).toBe(archive)

    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'enabled' }))
    apiMock.mockResolvedValueOnce(listed({ plugins: [bare] }))
    await screen.confirmOrigins()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const third = fetchMock.mock.calls[2]?.[1] as RequestInit
    expect(Array.from((third.body as FormData).entries())).toEqual([
      ['archive', archive],
      ['confirmOrigins', 'true'],
    ])
    expect(screen.notice.value).toBe('Installed and turned on.')
    expect(screen.archiveFile.value).toBeNull()
    expect(screen.formKey.value).toBe(1)
    expect(screen.plugins.value).toEqual([bare])
    expect(screen.originHold.value).toBeNull()
  })
})
