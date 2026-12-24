import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, ref, type Ref } from 'vue'
import { ApiError, api } from '../app/utils/api'
import { sitePartSaveReason, type SitePartDetail } from '../app/utils/site-parts'
import { defaultSitePartDoc, type BannerDoc } from '../shared/site-parts'
import { useSitePartEditor } from '../app/composables/useSitePartEditor'

declare global {
  function useState<T>(key: string, init?: () => T): Ref<T>
  function useRoute(): { params: Record<string, string | string[] | undefined>; query: Record<string, unknown> }
  function navigateTo(to: string, opts?: { replace?: boolean }): Promise<void>
}

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function mountComposable<T>(setup: () => T) {
  let result!: T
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
      result = setup()
      return () => null
    },
  }))
  app.mount({ tag: 'root' })
  return { result, unmount: () => app.unmount() }
}

function bannerDetail(message = 'Hello', revision = 3): SitePartDetail {
  return {
    part: {
      id: 'sp_banner',
      kind: 'banner',
      key: 'banner',
      label: 'Top strip',
      workflowState: 'draft',
      draftRevision: revision,
      draftVersionId: 'ver_d',
      publishedVersionId: 'ver_p',
    },
    doc: { ...(defaultSitePartDoc('banner') as BannerDoc), enabled: true, message },
    revision,
    review: null,
    checks: { blocking: [], warnings: [] },
  }
}

beforeEach(() => {
  const store = new Map<string, Ref<unknown>>()
  vi.stubGlobal('useState', <T>(key: string, init: () => T) => {
    if (!store.has(key)) store.set(key, ref(init()))
    return store.get(key) as Ref<T>
  })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  apiMock.mockReset()
})

describe('sitePartSaveReason', () => {
  it('names the kind, and the label when it is not the kind', () => {
    expect(sitePartSaveReason('header', 'Header', false)).toBe('Saved header in the site-part editor')
    expect(sitePartSaveReason('footer', 'Footer', false)).toBe('Saved footer in the site-part editor')
    expect(sitePartSaveReason('banner', 'Banner', false)).toBe('Saved banner in the site-part editor')
    expect(sitePartSaveReason('footer', 'Main footer', false)).toBe('Saved footer "Main footer" in the site-part editor')
    expect(sitePartSaveReason('menu', 'Main menu', false)).toBe('Saved menu "Main menu" in the site-part editor')
    expect(sitePartSaveReason('banner', 'Top strip', false)).toBe('Saved banner "Top strip" in the site-part editor')
    expect(sitePartSaveReason('menu', undefined, false)).toBe('Saved menu in the site-part editor')
    expect(sitePartSaveReason('footer', '  Footer  ', false)).toBe('Saved footer in the site-part editor')
  })

  it('says autosave when the save was automatic', () => {
    expect(sitePartSaveReason('header', 'Header', true)).toBe('Autosaved header in the site-part editor')
    expect(sitePartSaveReason('footer', 'Main footer', true)).toBe('Autosaved footer "Main footer" in the site-part editor')
  })
})

describe('useSitePartEditor autosave', () => {
  it('does not mark saved prematurely when an edit arrives mid-save, and sends a follow-up save with the updated revision', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce(bannerDetail('Initial', 3))
    const mounted = mountComposable(() => useSitePartEditor('sp_banner'))
    await mounted.result.load()
    apiMock.mockReset()

    const first = { ...(mounted.result.doc.value as BannerDoc), message: 'First' }
    const second = { ...(mounted.result.doc.value as BannerDoc), message: 'Second' }
    let resolveFirst: (value: unknown) => void = () => {}
    let resolveSecond: (value: unknown) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveSecond = resolve }))

    mounted.result.patch(first)
    expect(mounted.result.saveStatus.value).toBe('saving')
    await vi.advanceTimersByTimeAsync(600)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/site-parts/sp_banner/ops', {
      method: 'POST',
      body: { base_revision: 3, ops: [{ op: 'replace', doc: first }], reason: 'Autosaved banner "Top strip" in the site-part editor' },
    })

    // Second edit arrives while first save is in flight.
    mounted.result.patch(second)
    resolveFirst({ revision: 4, doc: first, warnings: [] })
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2))
    expect(mounted.result.saveStatus.value).toBe('saving')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/site-parts/sp_banner/ops', {
      method: 'POST',
      body: { base_revision: 4, ops: [{ op: 'replace', doc: second }], reason: 'Autosaved banner "Top strip" in the site-part editor' },
    })

    resolveSecond({ revision: 5, doc: second, warnings: [] })
    await vi.waitFor(() => expect(mounted.result.saveStatus.value).toBe('saved'))
    expect(mounted.result.revision.value).toBe(5)
    mounted.unmount()
  })

  it('flushes pending edits on unmount and preserves conflict recovery', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce(bannerDetail('Initial', 3))
    const mounted = mountComposable(() => useSitePartEditor('sp_banner'))
    await mounted.result.load()
    apiMock.mockReset()

    const theirs = { ...(mounted.result.doc.value as BannerDoc), message: 'Theirs' }
    const mine = { ...(mounted.result.doc.value as BannerDoc), message: 'Mine' }
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Changed elsewhere.', { current: { revision: 7, doc: theirs } }))
    mounted.result.patch(mine)
    await mounted.result.flush()
    expect(mounted.result.saveStatus.value).toBe('conflict')
    expect(mounted.result.conflict.value?.current.revision).toBe(7)

    // keepMine retries using server revision 7.
    apiMock.mockResolvedValueOnce({ revision: 8, doc: mine, warnings: [] })
    mounted.result.keepMine()
    await vi.waitFor(() => expect(mounted.result.saveStatus.value).toBe('saved'))
    expect(apiMock).toHaveBeenLastCalledWith('/site-parts/sp_banner/ops', {
      method: 'POST',
      body: { base_revision: 7, ops: [{ op: 'replace', doc: mine }], reason: 'Saved banner "Top strip" in the site-part editor' },
    })

    // Unmount flushes a pending debounced edit.
    const finalEdit = { ...(mounted.result.doc.value as BannerDoc), message: 'On leave' }
    apiMock.mockResolvedValueOnce({ revision: 9, doc: finalEdit, warnings: [] })
    mounted.result.patch(finalEdit)
    mounted.unmount()
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(3))
    expect(apiMock).toHaveBeenLastCalledWith('/site-parts/sp_banner/ops', {
      method: 'POST',
      body: { base_revision: 8, ops: [{ op: 'replace', doc: finalEdit }], reason: 'Saved banner "Top strip" in the site-part editor' },
    })
  })
})
