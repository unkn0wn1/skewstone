import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useSections } from '../app/composables/useSections'
import type { SectionTypeItem } from '../app/utils/section-types'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function item(over: Partial<SectionTypeItem> = {}): SectionTypeItem {
  return { type: 'Quote', label: 'Quote', category: 'Text', css: '', defaults: {}, sample: { text: '' }, ...over }
}

const quote = item({
  css: '.quote{color:red}',
  defaults: { text: 'Hi' },
  glassKind: 'card',
  glass: { off: true, tint: '#abc' },
})
const hero = item({ type: 'Hero', label: 'Hero', category: 'Headers', css: '.hero{}', defaults: { title: 'Welcome' }, sample: { title: '' } })

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  apiMock.mockReset()
})

async function flushPreview() {
  await vi.runAllTimersAsync()
}

describe('useSections', () => {
  it('loads section types and opens the first one', async () => {
    apiMock.mockResolvedValueOnce({ components: [quote, hero] })
    const screen = useSections(() => false)
    expect(screen.loading.value).toBe(true)
    expect(screen.expanded.value).toBe(false)
    expect(screen.defaultsText.value).toBe('{}')
    screen.errors.value = ['old']
    screen.notice.value = 'old'
    await screen.load()
    await flushPreview()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/components')
    expect(screen.items.value).toEqual([quote, hero])
    expect(screen.selected.value).toBe('Quote')
    expect(screen.current.value?.type).toBe('Quote')
    expect(screen.css.value).toBe('.quote{color:red}')
    expect(screen.defaultsText.value).toBe(JSON.stringify({ text: 'Hi' }, null, 2))
    expect(screen.glassOn.value).toBe(false)
    expect(screen.glassTint.value).toBe('#abc')
    expect(screen.errors.value).toEqual([])
    expect(screen.notice.value).toBe('')
    expect(screen.loadError.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(screen.payload.value).toEqual({ type: 'Quote', css: '.quote{color:red}', defaults: { text: 'Hi' } })
  })

  it('leaves the form closed when there is nothing to open', async () => {
    apiMock.mockResolvedValueOnce({ components: [] })
    const screen = useSections(() => false)
    await screen.load()
    await flushPreview()
    expect(screen.items.value).toEqual([])
    expect(screen.selected.value).toBeNull()
    expect(screen.current.value).toBeNull()
    expect(screen.payload.value).toBeNull()
    expect(screen.loading.value).toBe(false)
    expect(screen.loadError.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const screen = useSections(() => false)
    apiMock.mockResolvedValueOnce({ components: [hero] })
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Sections are down.'))
    screen.notice.value = 'Saved.'
    await screen.load()
    expect(screen.loadError.value).toBe('Sections are down.')
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([hero])
    expect(screen.selected.value).toBe('Hero')
    expect(screen.notice.value).toBe('Saved.')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.loadError.value).toBe('Section types could not be loaded.')
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([hero])

    apiMock.mockResolvedValueOnce({ components: [quote] })
    await screen.load()
    await flushPreview()
    expect(screen.items.value).toEqual([quote])
    expect(screen.selected.value).toBe('Quote')
    expect(screen.loadError.value).toBe('Section types could not be loaded.')
    expect(screen.loading.value).toBe(false)
  })

  it('does not save without an open type, or when defaults are not a JSON object', async () => {
    const screen = useSections(() => true)
    screen.errors.value = ['keep']
    await screen.save()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.errors.value).toEqual(['keep'])
    expect(screen.busy.value).toBe(false)

    screen.items.value = [hero]
    screen.select('Hero')
    screen.defaultsText.value = '[1]'
    screen.notice.value = 'Saved.'
    await screen.save()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.errors.value).toEqual(['Defaults must be a JSON object, for example {"text": "..."}.'])
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.busy.value).toBe(false)
    expect(screen.css.value).toBe('.hero{}')
  })

  it('saves css and defaults, and says when the live site is being rebuilt', async () => {
    const screen = useSections(() => true)
    const row = item({ type: 'Hero', label: 'Hero', category: 'Headers', css: '.hero{}', defaults: { title: 'Welcome' }, sample: { title: '' } })
    screen.items.value = [row]
    screen.select('Hero')
    screen.css.value = ' .hero{color:blue} '
    screen.defaultsText.value = '  {"title":"Hello"}  '
    screen.errors.value = ['old']
    screen.notice.value = 'old'
    let resolveSave: (value: { css: string; defaults: Record<string, unknown>; rebuilding: boolean }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const pending = screen.save()
    expect(screen.busy.value).toBe(true)
    expect(screen.errors.value).toEqual([])
    expect(screen.notice.value).toBe('old')
    resolveSave({ css: '.hero{color:blue}', defaults: { title: 'Hello' }, rebuilding: true })
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/components', {
      method: 'PUT',
      body: { type: 'Hero', css: ' .hero{color:blue} ', defaults: { title: 'Hello' } },
    })
    expect(screen.notice.value).toBe('Saved. The live site is being rebuilt with the new CSS.')
    expect(screen.errors.value).toEqual([])
    expect(screen.busy.value).toBe(false)
    expect(screen.css.value).toBe(' .hero{color:blue} ')
    expect(screen.defaultsText.value).toBe(JSON.stringify({ title: 'Hello' }, null, 2))
    expect(row.css).toBe('.hero{color:blue}')
    expect(row.defaults).toEqual({ title: 'Hello' })
    expect(row.glass).toBeUndefined()

    screen.defaultsText.value = '{}'
    apiMock.mockResolvedValueOnce({ css: '.hero{color:blue}', defaults: {}, rebuilding: false })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/components', {
      method: 'PUT',
      body: { type: 'Hero', css: ' .hero{color:blue} ', defaults: {} },
    })
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.busy.value).toBe(false)
  })

  it('sends glass for a glass type only when the person may change it', async () => {
    let allowed = false
    const screen = useSections(() => allowed)
    const card = item({ glassKind: 'card', glass: { off: true, tint: '#abc' }, css: '.card{}', defaults: { title: 'T' } })
    screen.items.value = [card]
    screen.select('Quote')
    screen.css.value = '.card{}'
    screen.defaultsText.value = '{"title":"T"}'

    apiMock.mockResolvedValueOnce({ css: '.card{}', defaults: { title: 'T' }, rebuilding: false })
    await screen.save()
    expect(apiMock).toHaveBeenCalledWith('/components', {
      method: 'PUT',
      body: { type: 'Quote', css: '.card{}', defaults: { title: 'T' } },
    })
    expect(card.glass).toEqual({ off: true, tint: '#abc' })

    allowed = true
    apiMock.mockResolvedValueOnce({ css: '.card{}', defaults: { title: 'T' }, rebuilding: false, glass: { off: true, tint: '#abc' } })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/components', {
      method: 'PUT',
      body: { type: 'Quote', css: '.card{}', defaults: { title: 'T' }, glass: { off: true, tint: '#abc' } },
    })
    expect(card.glass).toEqual({ off: true, tint: '#abc' })
    expect(screen.glassOn.value).toBe(false)
    expect(screen.glassTint.value).toBe('#abc')

    screen.glassOn.value = true
    screen.glassTint.value = ''
    apiMock.mockResolvedValueOnce({ css: '.card{}', defaults: { title: 'T' }, rebuilding: false, glass: null })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/components', {
      method: 'PUT',
      body: { type: 'Quote', css: '.card{}', defaults: { title: 'T' }, glass: null },
    })
    expect(card.glass).toBeNull()

    screen.glassTint.value = '#fff'
    apiMock.mockResolvedValueOnce({ css: '.card{}', defaults: { title: 'T' }, rebuilding: false, glass: { tint: '#fff' } })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/components', {
      method: 'PUT',
      body: { type: 'Quote', css: '.card{}', defaults: { title: 'T' }, glass: { tint: '#fff' } },
    })
    expect(card.glass).toEqual({ tint: '#fff' })
    expect(screen.glassOn.value).toBe(true)
    expect(screen.glassTint.value).toBe('#fff')

    screen.glassOn.value = false
    screen.glassTint.value = ''
    apiMock.mockResolvedValueOnce({ css: '.x{}', defaults: { title: 'T' }, rebuilding: false, glass: { off: true } })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/components', {
      method: 'PUT',
      body: { type: 'Quote', css: '.card{}', defaults: { title: 'T' }, glass: { off: true } },
    })
    expect(card.glass).toEqual({ off: true })
    expect(card.css).toBe('.x{}')
    expect(screen.css.value).toBe('.card{}')
    expect(screen.defaultsText.value).toBe(JSON.stringify({ title: 'T' }, null, 2))
  })

  it('shows field messages, the server message, or a plain line when a save fails', async () => {
    const screen = useSections(() => false)
    const row = item({ type: 'Hero', label: 'Hero', category: 'Headers', css: '.hero{}', defaults: { title: 'Hi' }, sample: { title: '' } })
    screen.items.value = [row]
    screen.select('Hero')
    screen.css.value = '.hero{}'
    screen.defaultsText.value = '{"title":"Hi"}'
    screen.notice.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Check the form.', {
      fields: [{ path: 'css', message: 'Too long.' }, { path: 'defaults.text', message: 'Required.' }],
    }))
    await screen.save()
    expect(screen.errors.value).toEqual(['css: Too long.', 'defaults.text: Required.'])
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.busy.value).toBe(false)
    expect(screen.css.value).toBe('.hero{}')
    expect(screen.defaultsText.value).toBe('{"title":"Hi"}')
    expect(row.css).toBe('.hero{}')
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Someone else saved this type.'))
    await screen.save()
    expect(screen.errors.value).toEqual(['Someone else saved this type.'])
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'No field list.', { fields: 'bad' }))
    await screen.save()
    expect(screen.errors.value).toEqual(['No field list.'])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save()
    expect(screen.errors.value).toEqual(['Something went wrong.'])
    expect(screen.notice.value).toBe('Saved.')
    expect(screen.busy.value).toBe(false)
    expect(screen.defaultsText.value).toBe('{"title":"Hi"}')
  })

  it('redraws the preview after typing stops, and keeps the last good one when defaults are not JSON', async () => {
    const screen = useSections(() => false)
    const plain = item({ type: 'Note', label: 'Note', glass: null, css: 'n{}', defaults: { body: 'Hi' } })
    screen.items.value = [plain]
    screen.errors.value = ['old']
    screen.notice.value = 'Saved.'
    screen.select('missing')
    expect(screen.selected.value).toBeNull()
    expect(screen.errors.value).toEqual(['old'])

    screen.select('Note')
    await flushPreview()
    expect(screen.selected.value).toBe('Note')
    expect(screen.css.value).toBe('n{}')
    expect(screen.defaultsText.value).toBe(JSON.stringify({ body: 'Hi' }, null, 2))
    expect(screen.glassOn.value).toBe(true)
    expect(screen.glassTint.value).toBe('')
    expect(screen.errors.value).toEqual([])
    expect(screen.notice.value).toBe('')
    expect(screen.payload.value).toEqual({ type: 'Note', css: 'n{}', defaults: { body: 'Hi' } })

    screen.css.value = 'first'
    screen.refreshPreview()
    screen.css.value = 'second'
    await vi.advanceTimersByTimeAsync(399)
    expect(screen.payload.value).toEqual({ type: 'Note', css: 'n{}', defaults: { body: 'Hi' } })
    await vi.advanceTimersByTimeAsync(1)
    expect(screen.payload.value).toEqual({ type: 'Note', css: 'second', defaults: { body: 'Hi' } })

    screen.defaultsText.value = '{bad'
    screen.refreshPreview(0)
    await flushPreview()
    expect(screen.payload.value).toEqual({ type: 'Note', css: 'second', defaults: { body: 'Hi' } })
  })
})
