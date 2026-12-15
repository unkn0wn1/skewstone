import { afterEach, describe, expect, it, vi } from 'vitest'
import { SITE_VOICE_MAX_CHARS } from '#shared/site-voice'
import { ApiError, api } from '../app/utils/api'
import { useSiteVoice, type SiteVoiceView } from '../app/composables/useSiteVoice'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function view(over: Partial<SiteVoiceView> = {}): SiteVoiceView {
  const text = over.text ?? ''
  return {
    text,
    limit: over.limit ?? SITE_VOICE_MAX_CHARS,
    length: over.length ?? text.length,
    isUnset: over.isUnset ?? text.trim().length === 0,
  }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useSiteVoice', () => {
  it('starts blank and loads the house style and the character limit', async () => {
    apiMock.mockResolvedValueOnce(view({ text: 'British spelling.', limit: 1200, isUnset: false }))
    const screen = useSiteVoice()
    expect(screen.loading.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.text.value).toBe('')
    expect(screen.limit.value).toBe(SITE_VOICE_MAX_CHARS)
    expect(screen.counterText.value).toBe(`0 of ${SITE_VOICE_MAX_CHARS.toLocaleString('en-GB')} characters`)

    screen.saved.value = 'Saved.'
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/site-voice')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.text.value).toBe('British spelling.')
    expect(screen.limit.value).toBe(1200)
    expect(screen.counterText.value).toBe(`17 of ${(1200).toLocaleString('en-GB')} characters`)
  })

  it('shows loading until the house style returns, and clears an earlier error while it waits', async () => {
    let resolveView: (value: SiteVoiceView) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveView = resolve }))
    const screen = useSiteVoice()
    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Saved.'

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.text.value).toBe('')
    resolveView(view({ text: '  Plain English.  ', isUnset: false }))
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.text.value).toBe('  Plain English.  ')
    expect(screen.counterText.value).toBe(`14 of ${SITE_VOICE_MAX_CHARS.toLocaleString('en-GB')} characters`)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    const screen = useSiteVoice()
    screen.saved.value = 'Saved.'
    screen.text.value = 'Keep this.'
    await screen.load()
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.loading.value).toBe(false)
    expect(screen.text.value).toBe('Keep this.')
    expect(screen.limit.value).toBe(SITE_VOICE_MAX_CHARS)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load site voice.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.loading.value).toBe(false)
    expect(screen.text.value).toBe('Keep this.')
  })

  it('puts the current text and says when the house style was saved or cleared', async () => {
    const screen = useSiteVoice()
    screen.text.value = '  Say supporters, not donors.  '
    screen.limit.value = 900
    screen.error.value = 'old'
    screen.saved.value = 'old'
    screen.loading.value = false
    apiMock.mockResolvedValueOnce(view({ text: 'Say supporters, not donors.', limit: 1500, isUnset: false }))
    await screen.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/site-voice', {
      method: 'PUT',
      body: { text: '  Say supporters, not donors.  ' },
    })
    expect(screen.text.value).toBe('Say supporters, not donors.')
    expect(screen.limit.value).toBe(1500)
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.counterText.value).toBe(`27 of ${(1500).toLocaleString('en-GB')} characters`)

    screen.text.value = '   '
    apiMock.mockResolvedValueOnce(view({ text: '', limit: 1500, isUnset: true }))
    await screen.save()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/site-voice', {
      method: 'PUT',
      body: { text: '   ' },
    })
    expect(screen.text.value).toBe('')
    expect(screen.saved.value).toBe('Cleared. Agents use the short unset sentence until you write a house style.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.counterText.value).toBe(`0 of ${(1500).toLocaleString('en-GB')} characters`)
  })

  it('shows saving until the write returns, and clears the previous note while it waits', async () => {
    let resolveView: (value: SiteVoiceView) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveView = resolve }))
    const screen = useSiteVoice()
    screen.text.value = 'Plain English.'
    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Saved.'

    const pending = screen.save()

    expect(screen.saving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.text.value).toBe('Plain English.')
    resolveView(view({ text: 'Plain English.', isUnset: false }))
    await pending
    expect(screen.saving.value).toBe(false)
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.text.value).toBe('Plain English.')
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useSiteVoice()
    screen.text.value = 'British spelling.'
    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'That house style is too long.'))
    await screen.save()
    expect(apiMock).toHaveBeenCalledWith('/settings/site-voice', {
      method: 'PUT',
      body: { text: 'British spelling.' },
    })
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.error.value).toBe('That house style is too long.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.text.value).toBe('British spelling.')

    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save()
    expect(screen.error.value).toBe('Could not save site voice.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.text.value).toBe('British spelling.')
  })
})
