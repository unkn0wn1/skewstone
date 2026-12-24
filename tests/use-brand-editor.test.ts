import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, effectScope } from 'vue'
import { cloneDraft } from '#shared/clone'
import { defaultBrandDoc, type BrandDoc } from '#shared/brand'
import { ApiError, api } from '../app/utils/api'
import { mediaFileUrl } from '../app/utils/media'
import { useBrandEditor, type BrandEditorKit, type BrandEditorKitStyle, type BrandEditorPack } from '../app/composables/useBrandEditor'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const pack: BrandEditorPack = {
  id: 'brd_1',
  workflowState: 'draft',
  publishedVersionId: 'ver_p',
  draftVersionId: 'ver_d',
}

const haven: BrandEditorKit = {
  key: 'haven',
  label: 'Haven',
  summary: 'Warm paper and a rust accent.',
  preview: { ink: '#1f1b16', paper: '#fffaf3', accent: '#b5471d', accentInk: '#fffaf3' },
}

function payload(over: {
  doc?: BrandDoc
  revision?: number
  review?: { id: string } | null
  warnings?: { path: string; message: string }[]
  pack?: Partial<BrandEditorPack>
} = {}) {
  return {
    pack: { ...pack, ...over.pack },
    doc: over.doc ?? defaultBrandDoc(),
    revision: over.revision ?? 4,
    review: over.review === undefined ? null : over.review,
    checks: { warnings: over.warnings ?? [] },
  }
}

function refresh(over: { pack?: Partial<BrandEditorPack>; review?: { id: string } | null; warnings?: { path: string; message: string }[] } = {}) {
  return {
    pack: { ...pack, ...over.pack },
    review: over.review === undefined ? null : over.review,
    checks: { warnings: over.warnings ?? [] },
  }
}

function screenOf(canEdit: () => unknown = () => true) {
  const scope = effectScope()
  return scope.run(() => useBrandEditor(canEdit))!
}

function mountScreen(canEdit: () => unknown = () => true) {
  let result!: ReturnType<typeof useBrandEditor>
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
      result = useBrandEditor(canEdit)
      return () => null
    },
  }))
  app.mount({ tag: 'root' })
  return { screen: result, unmount: () => app.unmount() }
}

async function loaded(canEdit: () => unknown = () => true) {
  apiMock.mockResolvedValueOnce(payload())
  const screen = screenOf(canEdit)
  await screen.load()
  apiMock.mockReset()
  return screen
}

const layoutsNote = 'This kit sets layouts for new sections. Sections already on the site stay as they are.'
const noLayoutsNote = 'This kit does not set layouts for new sections.'
const savedLayoutsNote = 'New sections will start with these layouts. Undo is in Agents, Changes.'
const withdrawn = 'The draft changed after a publish was started. Publish it again when you are ready.'

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  apiMock.mockReset()
})

describe('useBrandEditor', () => {
  it('starts from the default draft and loads the brand, both logos and the warnings', async () => {
    const screen = screenOf()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.submitting.value).toBe(false)
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.pack.value).toBeNull()
    expect(screen.doc.value).toEqual(defaultBrandDoc())
    expect(screen.warnings.value).toEqual([])
    expect(screen.logoPreview.value).toBeNull()
    expect(screen.logoDarkPreview.value).toBeNull()
    expect(screen.showKits.value).toBe(false)
    expect(screen.kits.value).toEqual([])
    expect(screen.kitKey.value).toBe('')
    expect(screen.kitApplying.value).toBe(false)
    expect(screen.kitUndo.value).toBeNull()
    expect(screen.kitDefaults.value).toEqual([])
    expect(screen.kitDefaultsNote.value).toBe('')
    expect(screen.withdrawnNotice.value).toBe('')
    expect(screen.publishNotice.value).toBe('')

    const doc = { ...defaultBrandDoc(), logoMediaId: 'med_logo', logoDarkMediaId: 'med_dark' }
    const warnings = [{ path: 'customCss', message: 'Check the sheet.' }]
    screen.error.value = 'Earlier problem.'
    let resolveLoad: (value: ReturnType<typeof payload>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.doc.value).toEqual(defaultBrandDoc())
    apiMock.mockResolvedValueOnce({ preview: 'logo.svg', renditions: ['logo.png'] })
    apiMock.mockResolvedValueOnce({ preview: null, renditions: ['dark.webp', 'dark.png'] })
    resolveLoad(payload({
      doc,
      revision: 4,
      review: { id: 'rev_1' },
      warnings,
      pack: { workflowState: 'in_review', publishedVersionId: 'ver_p', draftVersionId: 'ver_d' },
    }))
    await pending
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/brand')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/media/med_logo')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/media/med_dark')
    expect(screen.pack.value).toEqual({ id: 'brd_1', workflowState: 'in_review', publishedVersionId: 'ver_p', draftVersionId: 'ver_d' })
    expect(screen.doc.value).toEqual(doc)
    expect(screen.warnings.value).toEqual(warnings)
    expect(screen.logoPreview.value).toBe(mediaFileUrl('med_logo', 'logo.svg'))
    expect(screen.logoDarkPreview.value).toBe(mediaFileUrl('med_dark', 'dark.webp'))
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saveStatus.value).toBe('saved')
  })

  it('shows the server message when the brand fails to load, and a plain line for anything else', async () => {
    const doc = { ...defaultBrandDoc(), logoMediaId: 'med_logo' }
    apiMock.mockResolvedValueOnce(payload({ doc, warnings: [{ path: 'customCss', message: 'Kept.' }] }))
    apiMock.mockResolvedValueOnce({ preview: 'logo.svg' })
    const screen = screenOf()
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Brand is down.'))
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/brand')
    expect(screen.error.value).toBe('Brand is down.')
    expect(screen.loading.value).toBe(false)
    expect(screen.doc.value).toEqual(doc)
    expect(screen.warnings.value).toEqual([{ path: 'customCss', message: 'Kept.' }])
    expect(screen.logoPreview.value).toBe(mediaFileUrl('med_logo', 'logo.svg'))

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load the brand pack.')
    expect(screen.loading.value).toBe(false)
    expect(screen.doc.value).toEqual(doc)
    expect(screen.pack.value).toEqual(pack)
  })

  it('reloads quietly without logos that did not change, and leaves a failed quiet read to the caller', async () => {
    const doc = { ...defaultBrandDoc(), logoMediaId: 'med_logo', logoDarkMediaId: 'med_dark' }
    apiMock.mockResolvedValueOnce(payload({ doc })).mockResolvedValueOnce({ preview: 'logo.svg' }).mockResolvedValueOnce({ preview: 'dark.svg' })
    const screen = screenOf()
    await screen.load()
    screen.loading.value = true
    screen.error.value = 'Keep this.'
    screen.logoPreview.value = 'stay'
    screen.logoDarkPreview.value = 'stay-dark'
    const quietDoc = { ...doc, tokens: { ...doc.tokens, ink: '#102030' } }
    apiMock.mockResolvedValueOnce(payload({ doc: quietDoc, revision: 8 }))
    await screen.load({ quiet: true })
    expect(apiMock).toHaveBeenCalledTimes(4)
    expect(apiMock).toHaveBeenLastCalledWith('/brand')
    expect(screen.doc.value).toEqual(quietDoc)
    expect(screen.logoPreview.value).toBe('stay')
    expect(screen.logoDarkPreview.value).toBe('stay-dark')
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('Keep this.')

    const cleared = { ...quietDoc, logoMediaId: null, logoDarkMediaId: 'med_other' }
    apiMock.mockResolvedValueOnce(payload({ doc: cleared })).mockResolvedValueOnce({ preview: 'other.svg', renditions: ['other.png'] })
    await screen.load({ quiet: true })
    expect(apiMock).toHaveBeenNthCalledWith(5, '/brand')
    expect(apiMock).toHaveBeenNthCalledWith(6, '/media/med_other')
    expect(screen.logoPreview.value).toBeNull()
    expect(screen.logoDarkPreview.value).toBe(mediaFileUrl('med_other', 'other.svg'))
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('Keep this.')

    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That brand is gone.'))
    await expect(screen.load({ quiet: true })).rejects.toThrow('That brand is gone.')
    expect(screen.error.value).toBe('Keep this.')
    expect(screen.loading.value).toBe(true)
    expect(screen.doc.value).toEqual(cleared)
    expect(screen.logoDarkPreview.value).toBe(mediaFileUrl('med_other', 'other.svg'))
  })

  it('picks a logo file from the preview, then a vector or webp, then the first rendition', async () => {
    const screen = screenOf()
    apiMock.mockResolvedValueOnce({ preview: 'chosen.png', renditions: ['mark.svg'] })
    await screen.loadLogo('med_1')
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.logoPreview.value).toBe(mediaFileUrl('med_1', 'chosen.png'))
    expect(screen.logoDarkPreview.value).toBeNull()

    apiMock.mockResolvedValueOnce({ preview: null, renditions: ['a.png', 'mark.svg', 'b.webp'] })
    await screen.loadLogoDark('med_2')
    expect(apiMock).toHaveBeenCalledWith('/media/med_2')
    expect(screen.logoDarkPreview.value).toBe(mediaFileUrl('med_2', 'mark.svg'))
    expect(screen.logoPreview.value).toBe(mediaFileUrl('med_1', 'chosen.png'))

    apiMock.mockResolvedValueOnce({ preview: null, renditions: ['a.png', 'c.webp'] })
    await screen.loadLogo('med_3')
    expect(screen.logoPreview.value).toBe(mediaFileUrl('med_3', 'c.webp'))

    apiMock.mockResolvedValueOnce({ preview: null, renditions: ['a.png', 'b.jpg'] })
    await screen.loadLogo('med_4')
    expect(screen.logoPreview.value).toBe(mediaFileUrl('med_4', 'a.png'))

    apiMock.mockResolvedValueOnce({ preview: null, renditions: [] })
    await screen.loadLogo('med_5')
    expect(screen.logoPreview.value).toBeNull()

    apiMock.mockResolvedValueOnce({ preview: null })
    await screen.loadLogo('med_6')
    expect(screen.logoPreview.value).toBeNull()

    apiMock.mockRejectedValueOnce(new Error('media down'))
    await screen.loadLogo('med_7')
    expect(screen.logoPreview.value).toBeNull()
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(true)
  })

  it('does not save when editing is not allowed', async () => {
    vi.useFakeTimers()
    const blocked = screenOf(() => false)
    blocked.doc.value = { ...defaultBrandDoc(), tokens: { ...defaultBrandDoc().tokens, ink: '#112233' } }
    blocked.error.value = 'keep'
    blocked.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(apiMock).not.toHaveBeenCalled()
    expect(blocked.saveStatus.value).toBe('saved')
    expect(blocked.error.value).toBe('keep')

    let allow = true
    apiMock.mockResolvedValueOnce(payload())
    const screen = screenOf(() => allow)
    await screen.load()
    apiMock.mockReset()
    vi.useFakeTimers()
    screen.doc.value = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    screen.scheduleSave()
    expect(screen.saveStatus.value).toBe('saving')
    allow = false
    await vi.advanceTimersByTimeAsync(600)
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.saveStatus.value).toBe('saved')
  })

  it('waits out the pause, posts the latest draft, then reloads the pack', async () => {
    const screen = await loaded()
    vi.useFakeTimers()
    const first = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    const second = { ...first, tokens: { ...first.tokens, ink: '#abcdef' } }
    const fromSave = [{ path: 'customCss', message: 'From the save.' }]
    const fromPack = [{ path: 'fonts.hosted', message: 'Two is plenty.' }]
    apiMock.mockResolvedValueOnce({ revision: 9, doc: second, warnings: fromSave }).mockResolvedValueOnce(refresh({
      pack: { draftVersionId: 'ver_d2' },
      review: { id: 'rev_9' },
      warnings: fromPack,
    }))
    screen.error.value = 'old'
    screen.doc.value = first
    screen.scheduleSave()
    expect(screen.saveStatus.value).toBe('saving')
    expect(screen.error.value).toBe('old')
    await vi.advanceTimersByTimeAsync(200)
    screen.doc.value = second
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(599)
    expect(apiMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 4, doc: cloneDraft(second), reason: 'Autosaved the brand in Brand and Design' },
    })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/brand')
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.error.value).toBe('')
    expect(screen.doc.value).toEqual(second)
    expect(screen.warnings.value).toEqual(fromPack)
    expect(screen.pack.value).toEqual({ ...pack, draftVersionId: 'ver_d2' })

    const again = { ...second, tokens: { ...second.tokens, paper: '#ffffff' } }
    apiMock.mockResolvedValueOnce({ revision: 10, warnings: [] }).mockResolvedValueOnce(refresh())
    screen.doc.value = again
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(apiMock).toHaveBeenLastCalledWith('/brand')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 9, doc: cloneDraft(again), reason: 'Autosaved the brand in Brand and Design' },
    })
    expect(screen.saveStatus.value).toBe('saved')
  })

  it('shows the server message, the error text, or a plain line when a save fails', async () => {
    const screen = await loaded()
    vi.useFakeTimers()
    const next = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    screen.doc.value = next
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Use a hex colour.'))
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 4, doc: cloneDraft(next), reason: 'Autosaved the brand in Brand and Design' },
    })
    expect(screen.error.value).toBe('Use a hex colour.')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.doc.value).toEqual(next)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(screen.error.value).toBe('offline')
    expect(screen.saveStatus.value).toBe('error')

    apiMock.mockRejectedValueOnce('nope')
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(screen.error.value).toBe('Could not save the brand pack.')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.doc.value).toEqual(next)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('says when a save withdraws a publish, and keeps the new revision when the pack reload fails', async () => {
    const screen = await loaded()
    vi.useFakeTimers()
    const next = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    const kept = [{ path: 'customCss', message: 'Kept from the save.' }]
    apiMock.mockResolvedValueOnce({ revision: 8, warnings: kept, reviewWithdrawn: true }).mockResolvedValueOnce(refresh({ review: null }))
    screen.doc.value = next
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(screen.withdrawnNotice.value).toBe(withdrawn)
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.warnings.value).toEqual([])

    const again = { ...next, tokens: { ...next.tokens, paper: '#ffffff' } }
    apiMock.mockResolvedValueOnce({ revision: 9, warnings: [] }).mockResolvedValueOnce(refresh())
    screen.doc.value = again
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(screen.withdrawnNotice.value).toBe(withdrawn)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 8, doc: cloneDraft(again), reason: 'Autosaved the brand in Brand and Design' },
    })

    apiMock.mockResolvedValueOnce({ revision: 12, warnings: kept }).mockRejectedValueOnce(new Error('pack down'))
    screen.doc.value = next
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(screen.error.value).toBe('pack down')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.warnings.value).toEqual(kept)
    expect(screen.doc.value).toEqual(next)

    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    apiMock.mockReset()
    await screen.onSubmit()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.submitting.value).toBe(false)
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(screen.withdrawnNotice.value).toBe(withdrawn)
    expect(screen.error.value).toBe('pack down')
  })

  it('keeps the save warnings when the pack reload has none', async () => {
    const screen = await loaded()
    vi.useFakeTimers()
    const kept = [{ path: 'customCss', message: 'Kept from the save.' }]
    apiMock.mockResolvedValueOnce({ revision: 8, warnings: kept }).mockResolvedValueOnce({ pack, review: { id: 'rev_1' } })
    screen.doc.value = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(screen.warnings.value).toEqual(kept)
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.pack.value).toEqual(pack)
  })

  it('loads the kit list once and selects the first', async () => {
    const screen = screenOf()
    const lumen: BrandEditorKit = { ...haven, key: 'lumen', label: 'Lumen', summary: 'Bright.' }
    screen.error.value = 'old'
    let resolveList: (value: { kits: BrandEditorKit[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const pending = screen.openKits()
    expect(screen.showKits.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.kits.value).toEqual([])
    resolveList({ kits: [haven, lumen] })
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/kits')
    expect(screen.kits.value).toEqual([haven, lumen])
    expect(screen.kitKey.value).toBe('haven')

    apiMock.mockReset()
    screen.kitKey.value = 'lumen'
    screen.error.value = 'later'
    await screen.openKits()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('')
    expect(screen.kitKey.value).toBe('lumen')
    expect(screen.showKits.value).toBe(true)
  })

  it('shows the server message when kits fail to load, and a plain line for anything else', async () => {
    const screen = screenOf()
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Kits are down.'))
    await screen.openKits()
    expect(apiMock).toHaveBeenCalledWith('/kits')
    expect(screen.error.value).toBe('Kits are down.')
    expect(screen.kits.value).toEqual([])
    expect(screen.kitKey.value).toBe('')
    expect(screen.showKits.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.openKits()
    expect(screen.error.value).toBe('Could not load the kits.')
    expect(screen.kits.value).toEqual([])

    apiMock.mockResolvedValueOnce({ kits: [] })
    await screen.openKits()
    expect(screen.kits.value).toEqual([])
    expect(screen.kitKey.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.showKits.value).toBe(true)
  })

  it('does not apply a kit until one is chosen, and ignores a second click while the first is running', async () => {
    const screen = await loaded()
    const before = cloneDraft(screen.doc.value)
    screen.error.value = 'keep'
    screen.kitKey.value = ''
    await screen.useKit()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('keep')
    expect(screen.kitApplying.value).toBe(false)
    expect(screen.doc.value).toEqual(before)

    screen.kitKey.value = 'haven'
    screen.showKits.value = true
    let resolveLook: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLook = resolve }))
    const pending = screen.useKit()
    expect(screen.kitApplying.value).toBe(true)
    expect(screen.error.value).toBe('')
    await screen.useKit()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/kits/get', { method: 'POST', body: { key: 'haven', part: 'look' } })
    resolveLook({ ready: false, uploads: [], edit_brand: { set: { theme: 'showcase' } }, component_styles: [] })
    await pending
    expect(screen.error.value).toBe('The kit still names a picture that is not in the library.')
    expect(screen.kitApplying.value).toBe(false)
    expect(screen.showKits.value).toBe(true)
    expect(screen.doc.value).toEqual(before)
    expect(screen.kitUndo.value).toBeNull()
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('applies a kit look, keeps the previous logo when the kit clears it, and undoes that look', async () => {
    const screen = await loaded()
    screen.logoPreview.value = 'previous-logo'
    screen.doc.value = { ...cloneDraft(screen.doc.value), customCss: 'a { color: red }' }
    screen.showKits.value = true
    screen.kitKey.value = 'haven'
    const started = cloneDraft(screen.doc.value)
    const styles: BrandEditorKitStyle[] = [{ type: 'Hero', defaults: { layout: 'medium' } }]
    apiMock
      .mockResolvedValueOnce({
        ready: true,
        uploads: [],
        edit_brand: { set: { theme: 'showcase', logoMediaId: null }, unset: ['customCss'] },
        component_styles: styles,
      })
      .mockResolvedValueOnce({ revision: 5, warnings: [] })
      .mockResolvedValueOnce(refresh({ pack: { draftVersionId: 'ver_kit' } }))
    await screen.useKit()
    const sent = apiMock.mock.calls[0]
    expect(sent?.[0]).toBe('/kits/get')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/manage/brand/replace', expect.objectContaining({ method: 'POST' }))
    const body = apiMock.mock.calls[1]?.[1] as { body: { base_revision: number; doc: BrandDoc & { customCss?: string }; reason: string } }
    expect(body.body.base_revision).toBe(4)
    expect(body.body.doc.theme).toBe('showcase')
    expect(body.body.doc.logoMediaId).toBeNull()
    expect(body.body.doc.customCss).toBeUndefined()
    expect(body.body.doc.tokens).toEqual(started.tokens)
    expect(body.body.reason).toBe('Applied a site kit in Brand and Design')
    expect(screen.doc.value.theme).toBe('showcase')
    expect(screen.logoPreview.value).toBe('previous-logo')
    expect(screen.kitUndo.value).toEqual(started)
    expect(screen.kitDefaults.value).toEqual(styles)
    expect(screen.kitDefaultsNote.value).toBe(layoutsNote)
    expect(screen.showKits.value).toBe(false)
    expect(screen.kitApplying.value).toBe(false)
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.pack.value?.draftVersionId).toBe('ver_kit')

    apiMock.mockResolvedValueOnce({ revision: 6, warnings: [] }).mockResolvedValueOnce(refresh())
    await screen.undoKitLook()
    expect(apiMock).toHaveBeenNthCalledWith(4, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 5, doc: started, reason: 'Undid a site kit in Brand and Design' },
    })
    expect(screen.doc.value).toEqual(started)
    expect(screen.logoPreview.value).toBe('previous-logo')
    expect(screen.kitUndo.value).toBeNull()
    expect(screen.kitDefaults.value).toEqual([])
    expect(screen.kitDefaultsNote.value).toBe('')
    expect(screen.saveStatus.value).toBe('saved')
  })

  it('imports kit pictures in batches of twenty, then uses the look that names those files', async () => {
    const screen = await loaded()
    screen.kitKey.value = 'haven'
    const keys = Array.from({ length: 21 }, (_, i) => `pic-${i}.jpg`)
    const firstIds = Object.fromEntries(keys.slice(0, 20).map((key) => [key, `id-${key}`]))
    const restIds = { [keys[20]!]: `id-${keys[20]}` }
    const mediaIds = { ...firstIds, ...restIds }
    apiMock
      .mockResolvedValueOnce({ ready: false, uploads: keys.map((key) => ({ key })), edit_brand: { set: { theme: 'default' } }, component_styles: [] })
      .mockResolvedValueOnce({ media_ids: firstIds })
      .mockResolvedValueOnce({ media_ids: restIds })
      .mockResolvedValueOnce({
        ready: true,
        uploads: [],
        edit_brand: { set: { theme: 'showcase', logoMediaId: 'med_kit' } },
        component_styles: [],
      })
      .mockResolvedValueOnce({ preview: 'kit.svg' })
      .mockResolvedValueOnce({ revision: 5, warnings: [] })
      .mockResolvedValueOnce(refresh())
    await screen.useKit()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'look' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/import', { method: 'POST', body: { key: 'haven', media: keys.slice(0, 20), reason: 'Imported pictures from a site kit' } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/kits/import', { method: 'POST', body: { key: 'haven', media: keys.slice(20), reason: 'Imported pictures from a site kit' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/kits/get', { method: 'POST', body: { key: 'haven', part: 'look', media_ids: mediaIds } })
    expect(apiMock).toHaveBeenNthCalledWith(5, '/media/med_kit')
    expect(apiMock).toHaveBeenNthCalledWith(6, '/manage/brand/replace', expect.objectContaining({ method: 'POST' }))
    expect(screen.doc.value.theme).toBe('showcase')
    expect(screen.doc.value.logoMediaId).toBe('med_kit')
    expect(screen.logoPreview.value).toBe(mediaFileUrl('med_kit', 'kit.svg'))
    expect(screen.kitDefaultsNote.value).toBe(noLayoutsNote)
    expect(screen.showKits.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(7)
  })

  it('stops when the imported kit still names a missing picture', async () => {
    const screen = await loaded()
    const before = cloneDraft(screen.doc.value)
    screen.kitKey.value = 'haven'
    screen.showKits.value = true
    apiMock
      .mockResolvedValueOnce({ ready: true, uploads: [{ key: 'a.jpg' }], edit_brand: { set: { theme: 'showcase' } }, component_styles: [] })
      .mockResolvedValueOnce({ media_ids: { 'a.jpg': 'med_a' } })
      .mockResolvedValueOnce({ ready: false, uploads: [], edit_brand: { set: { theme: 'showcase' } }, component_styles: [] })
    await screen.useKit()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/kits/import', { method: 'POST', body: { key: 'haven', media: ['a.jpg'], reason: 'Imported pictures from a site kit' } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/kits/get', {
      method: 'POST',
      body: { key: 'haven', part: 'look', media_ids: { 'a.jpg': 'med_a' } },
    })
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(screen.error.value).toBe('The kit still names a picture that is not in the library.')
    expect(screen.doc.value).toEqual(before)
    expect(screen.showKits.value).toBe(true)
    expect(screen.kitApplying.value).toBe(false)
    expect(screen.kitUndo.value).toBeNull()
  })

  it('puts the draft back when the kit cannot be saved, and shows the kit error when the look fails', async () => {
    const screen = await loaded()
    screen.logoPreview.value = 'logo-a'
    screen.kitKey.value = 'haven'
    screen.showKits.value = true
    const before = cloneDraft(screen.doc.value)
    apiMock
      .mockResolvedValueOnce({ ready: true, uploads: [], edit_brand: { set: { theme: 'showcase' } }, component_styles: [{ type: 'Hero', defaults: { layout: 'medium' } }] })
      .mockRejectedValueOnce(new ApiError(409, 'conflict', 'Someone else saved the brand.'))
    await screen.useKit()
    expect(screen.doc.value).toEqual(before)
    expect(screen.logoPreview.value).toBe('logo-a')
    expect(screen.error.value).toBe('Someone else saved the brand.')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.kitUndo.value).toBeNull()
    expect(screen.kitDefaults.value).toEqual([])
    expect(screen.showKits.value).toBe(true)
    expect(screen.kitApplying.value).toBe(false)

    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That kit is gone.'))
    await screen.useKit()
    expect(screen.error.value).toBe('That kit is gone.')
    expect(screen.doc.value).toEqual(before)
    expect(screen.logoPreview.value).toBe('logo-a')

    apiMock
      .mockResolvedValueOnce({ ready: true, uploads: [{ key: 'a.jpg' }], edit_brand: { set: {} }, component_styles: [] })
      .mockRejectedValueOnce(new Error('offline'))
    await screen.useKit()
    expect(screen.error.value).toBe('Could not load that kit.')
    expect(screen.doc.value).toEqual(before)
    expect(screen.logoPreview.value).toBe('logo-a')
    expect(screen.kitApplying.value).toBe(false)
  })

  it('puts the current look back when undoing a kit fails', async () => {
    const screen = await loaded()
    screen.kitKey.value = 'haven'
    screen.logoPreview.value = 'previous-logo'
    const started = cloneDraft(screen.doc.value)
    apiMock
      .mockResolvedValueOnce({ ready: true, uploads: [], edit_brand: { set: { theme: 'showcase' } }, component_styles: [{ type: 'Hero', defaults: { layout: 'medium' } }] })
      .mockResolvedValueOnce({ revision: 5, warnings: [] })
      .mockResolvedValueOnce(refresh())
    await screen.useKit()
    const applied = cloneDraft(screen.doc.value)
    expect(screen.kitUndo.value).toEqual(started)

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Could not undo.'))
    await screen.undoKitLook()
    expect(screen.doc.value).toEqual(applied)
    expect(screen.logoPreview.value).toBe('previous-logo')
    expect(screen.error.value).toBe('Could not undo.')
    expect(screen.saveStatus.value).toBe('error')
    expect(screen.kitUndo.value).toEqual(started)
    expect(screen.kitDefaults.value).toEqual([{ type: 'Hero', defaults: { layout: 'medium' } }])

    apiMock.mockResolvedValueOnce({ revision: 6, warnings: [] }).mockResolvedValueOnce(refresh())
    await screen.undoKitLook()
    expect(apiMock).toHaveBeenNthCalledWith(5, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 5, doc: started, reason: 'Undid a site kit in Brand and Design' },
    })
    expect(screen.doc.value).toEqual(started)
    expect(screen.kitUndo.value).toBeNull()
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.error.value).toBe('')
  })

  it('does nothing when there is no kit look to undo', async () => {
    const screen = await loaded()
    await screen.undoKitLook()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.kitUndo.value).toBeNull()
  })

  it('saves kit layouts for new sections, and stops at the first failure', async () => {
    const screen = screenOf()
    const styles: BrandEditorKitStyle[] = [
      { type: 'Hero', defaults: { layout: 'medium' } },
      { type: 'Stats', defaults: { layout: 'plain' } },
    ]
    screen.kitDefaults.value = styles
    screen.kitDefaultsNote.value = layoutsNote
    screen.error.value = 'old'
    apiMock.mockResolvedValue({})
    await screen.applyKitDefaults()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/components', { method: 'PUT', body: { type: 'Hero', defaults: { layout: 'medium' } } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/components', { method: 'PUT', body: { type: 'Stats', defaults: { layout: 'plain' } } })
    expect(screen.kitDefaults.value).toEqual([])
    expect(screen.kitDefaultsNote.value).toBe(savedLayoutsNote)
    expect(screen.error.value).toBe('')

    screen.kitDefaults.value = []
    screen.kitDefaultsNote.value = 'old'
    apiMock.mockReset()
    await screen.applyKitDefaults()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.kitDefaultsNote.value).toBe(savedLayoutsNote)

    screen.kitDefaults.value = styles
    screen.kitDefaultsNote.value = layoutsNote
    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(422, 'invalid', 'That layout is not known.'))
    await screen.applyKitDefaults()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.error.value).toBe('That layout is not known.')
    expect(screen.kitDefaults.value).toEqual(styles)
    expect(screen.kitDefaultsNote.value).toBe(layoutsNote)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.applyKitDefaults()
    expect(screen.error.value).toBe('Could not save those layouts.')
    expect(screen.kitDefaults.value).toEqual(styles)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('publishes the trimmed note, reads the brand until it has settled, then loads quietly', async () => {
    const screen = await loaded()
    screen.showSubmit.value = true
    screen.submitNote.value = '  Ship the look  '
    screen.error.value = 'old'
    screen.withdrawnNotice.value = withdrawn
    screen.publishNotice.value = 'Still publishing. Refresh the page to see whether it went live.'
    const quietDoc = { ...defaultBrandDoc(), tokens: { ...defaultBrandDoc().tokens, ink: '#102030' } }
    const settled = payload({
      doc: quietDoc,
      revision: 11,
      pack: { workflowState: 'published', publishedVersionId: 'ver_d2', draftVersionId: 'ver_d2' },
    })
    let resolvePublish: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePublish = resolve }))
    apiMock.mockResolvedValueOnce(payload({ pack: { workflowState: 'published', publishedVersionId: 'ver_d2', draftVersionId: 'ver_d2' } }))
    apiMock.mockResolvedValueOnce(settled)
    const pending = screen.onSubmit()
    await vi.waitFor(() => expect(screen.submitting.value).toBe(true))
    expect(screen.error.value).toBe('')
    expect(screen.withdrawnNotice.value).toBe('')
    expect(screen.publishNotice.value).toBe('')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('  Ship the look  ')
    resolvePublish({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(1, '/brand/publish', { method: 'POST', body: { note: 'Ship the look' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/brand')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/brand')
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(screen.doc.value).toEqual(quietDoc)
    expect(screen.pack.value).toEqual(settled.pack)
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.submitting.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.publishNotice.value).toBe('Live')
    expect(screen.error.value).toBe('')
    expect(screen.saveStatus.value).toBe('saved')
  })

  it('sends an empty body when the note is blank, and saves a pending edit before publishing', async () => {
    const screen = await loaded()
    screen.submitNote.value = '   '
    screen.showSubmit.value = true
    const settled = payload({ pack: { workflowState: 'published', publishedVersionId: 'ver_d', draftVersionId: 'ver_d' } })
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(settled).mockResolvedValueOnce(settled)
    await screen.onSubmit()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/brand/publish', { method: 'POST', body: {} })
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')

    const next = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    screen.doc.value = next
    screen.scheduleSave()
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    apiMock
      .mockResolvedValueOnce({ revision: 6, warnings: [] })
      .mockResolvedValueOnce(refresh())
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(settled)
      .mockResolvedValueOnce(settled)
    await screen.onSubmit()
    expect(apiMock).toHaveBeenNthCalledWith(4, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 4, doc: cloneDraft(next), reason: 'Autosaved the brand in Brand and Design' },
    })
    expect(apiMock).toHaveBeenNthCalledWith(6, '/brand/publish', { method: 'POST', body: { note: 'Ship it' } })
    expect(screen.saveStatus.value).toBe('saved')
    expect(screen.submitting.value).toBe(false)
    expect(screen.showSubmit.value).toBe(false)
  })

  it('does not publish when the save fails', async () => {
    const screen = await loaded()
    const next = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    screen.doc.value = next
    screen.scheduleSave()
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    screen.withdrawnNotice.value = withdrawn
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Fix the colours.'))
    await screen.onSubmit()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 4, doc: cloneDraft(next), reason: 'Autosaved the brand in Brand and Design' },
    })
    expect(screen.error.value).toBe('Fix the colours.')
    expect(screen.submitting.value).toBe(false)
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(screen.withdrawnNotice.value).toBe(withdrawn)
    expect(screen.saveStatus.value).toBe('error')
  })

  it('shows the server message when publishing fails, and a plain line for anything else', async () => {
    const screen = await loaded()
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    screen.pack.value = pack
    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'A publish is already running.'))
    await screen.onSubmit()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/brand/publish', { method: 'POST', body: { note: 'Ship it' } })
    expect(screen.error.value).toBe('A publish is already running.')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(screen.submitting.value).toBe(false)
    expect(screen.pack.value).toEqual(pack)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.onSubmit()
    expect(screen.error.value).toBe('Could not publish this.')
    expect(screen.showSubmit.value).toBe(true)
    expect(screen.submitNote.value).toBe('Ship it')
    expect(screen.submitting.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('reports a failed quiet reload as a publish failure', async () => {
    const screen = await loaded()
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    apiMock
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(payload({ pack: { workflowState: 'published', draftVersionId: 'ver_2', publishedVersionId: 'ver_2' } }))
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Could not refresh.'))
    await screen.onSubmit()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/brand/publish', { method: 'POST', body: { note: 'Ship it' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/brand')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/brand')
    expect(screen.error.value).toBe('Could not refresh.')
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.submitting.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.pack.value?.workflowState).toBe('published')
    expect(screen.pack.value?.draftVersionId).toBe('ver_2')
    expect(screen.pack.value?.publishedVersionId).toBe('ver_2')
  })

  it('reads again while publishing is still approved, and skips the quiet load when that wait runs out', async () => {
    const screen = await loaded()
    vi.useFakeTimers()
    screen.showSubmit.value = true
    screen.submitNote.value = 'Ship it'
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/brand/publish') return {}
      return payload({ pack: { workflowState: 'approved', draftVersionId: 'ver_d2', publishedVersionId: 'ver_p' } })
    })
    const pending = screen.onSubmit()
    await vi.advanceTimersByTimeAsync(30_000)
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(1, '/brand/publish', { method: 'POST', body: { note: 'Ship it' } })
    expect(screen.publishNotice.value).toBe('Still publishing. Refresh the page to see whether it went live.')
    expect(screen.submitting.value).toBe(false)
    expect(screen.showSubmit.value).toBe(false)
    expect(screen.submitNote.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(screen.pack.value?.workflowState).toBe('approved')
    expect(apiMock.mock.calls.filter((call) => call[0] === '/brand')).toHaveLength(76)
    expect(apiMock.mock.calls.some((call) => call[0] === '/manage/brand/replace')).toBe(false)
  })

  it('serializes edits that arrive during an in-flight save with the updated revision and never displays saved prematurely', async () => {
    const screen = await loaded()
    vi.useFakeTimers()
    const first = { ...cloneDraft(screen.doc.value), tokens: { ...screen.doc.value.tokens, ink: '#112233' } }
    const second = { ...first, tokens: { ...first.tokens, ink: '#445566' } }

    let resolveSave1: (value: unknown) => void = () => {}
    let resolveSave2: (value: unknown) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveSave1 = resolve }))
      .mockResolvedValueOnce(refresh())
      .mockReturnValueOnce(new Promise((resolve) => { resolveSave2 = resolve }))
      .mockResolvedValueOnce(refresh())

    screen.doc.value = first
    screen.scheduleSave()
    await vi.advanceTimersByTimeAsync(600)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 4, doc: first, reason: 'Autosaved the brand in Brand and Design' },
    })

    // Second edit arrives while save #1 is in flight.
    screen.doc.value = second
    screen.scheduleSave()
    resolveSave1({ revision: 5, doc: first, warnings: [] })
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(3))
    expect(screen.saveStatus.value).toBe('saving')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 5, doc: second, reason: 'Autosaved the brand in Brand and Design' },
    })

    resolveSave2({ revision: 6, doc: second, warnings: [] })
    await vi.waitFor(() => expect(screen.saveStatus.value).toBe('saved'))
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('flushes pending edits on unmount and skips flushing when clean', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce(payload())
    const mounted = mountScreen()
    await mounted.screen.load()
    apiMock.mockReset()

    const edited = { ...cloneDraft(mounted.screen.doc.value), tokens: { ...mounted.screen.doc.value.tokens, ink: '#123456' } }
    apiMock.mockResolvedValueOnce({ revision: 5, doc: edited, warnings: [] }).mockResolvedValueOnce(refresh())
    mounted.screen.doc.value = edited
    mounted.screen.scheduleSave()
    mounted.unmount()
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2))
    expect(apiMock).toHaveBeenNthCalledWith(1, '/manage/brand/replace', {
      method: 'POST',
      body: { base_revision: 4, doc: edited, reason: 'Autosaved the brand in Brand and Design' },
    })

    apiMock.mockReset()
    apiMock.mockResolvedValueOnce(payload())
    const clean = mountScreen()
    await clean.screen.load()
    apiMock.mockReset()
    clean.unmount()
    await vi.advanceTimersByTimeAsync(1000)
    expect(apiMock).not.toHaveBeenCalled()
  })
})
