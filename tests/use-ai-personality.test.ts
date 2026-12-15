import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useAiPersonality, type SoulView } from '../app/composables/useAiPersonality'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const view: SoulView = {
  text: 'Hello <!-- hide --> there',
  defaultText: 'Write in plain English, with British spelling.',
  strippedLength: 12,
  limit: 39000,
  rawLimit: 200000,
  isDefault: false,
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useAiPersonality', () => {
  it('loads the personality and counts the characters the AI sees', async () => {
    apiMock.mockResolvedValueOnce(view)
    const screen = useAiPersonality()
    expect(screen.loading.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/soul')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.text.value).toBe('Hello <!-- hide --> there')
    expect(screen.savedText.value).toBe('Hello <!-- hide --> there')
    expect(screen.defaultText.value).toBe('Write in plain English, with British spelling.')
    expect(screen.counterText.value).toBe('12 of 39,000 characters the AI sees (comments not counted)')

    screen.text.value = 'Hi'
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.counterText.value).toBe('2 of 39,000 characters the AI sees (comments not counted)')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    const screen = useAiPersonality()
    screen.saved.value = 'Saved.'
    screen.text.value = 'Keep this.'
    await screen.load()
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.loading.value).toBe(false)
    expect(screen.text.value).toBe('Keep this.')
    expect(screen.savedText.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load the personality.')
    expect(screen.loading.value).toBe(false)
    expect(screen.text.value).toBe('Keep this.')
  })

  it('puts the personality text and stores the view the server returns', async () => {
    const screen = useAiPersonality()
    screen.text.value = '  Be brief.  '
    screen.error.value = 'old'
    screen.saved.value = 'old'
    const stored: SoulView = { ...view, text: 'Be brief.' }
    apiMock.mockResolvedValueOnce(stored)
    const reload = vi.fn(async () => {
      expect(screen.saving.value).toBe(true)
      expect(screen.saved.value).toBe('Saved.')
    })
    await screen.save(reload)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/soul', { method: 'PUT', body: { text: '  Be brief.  ' } })
    expect(screen.text.value).toBe('Be brief.')
    expect(screen.savedText.value).toBe('Be brief.')
    expect(screen.defaultText.value).toBe(view.defaultText)
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(screen.counterText.value).toBe('9 of 39,000 characters the AI sees (comments not counted)')
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useAiPersonality()
    screen.text.value = 'Too long'
    screen.saved.value = 'Saved.'
    const reload = vi.fn(async () => {})
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'That personality is too long.'))
    await screen.save(reload)
    expect(apiMock).toHaveBeenCalledWith('/settings/soul', { method: 'PUT', body: { text: 'Too long' } })
    expect(screen.error.value).toBe('That personality is too long.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.text.value).toBe('Too long')
    expect(reload).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)

    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save(reload)
    expect(screen.error.value).toBe('Could not save the personality.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.text.value).toBe('Too long')
    expect(reload).not.toHaveBeenCalled()
  })

  it('shows the server message when proposals fail to reload, and a plain line for anything else', async () => {
    const screen = useAiPersonality()
    screen.text.value = 'Be brief.'
    apiMock.mockResolvedValue(view)
    const reload = vi.fn().mockRejectedValueOnce(new ApiError(500, 'internal', 'Proposals are down.'))
    await screen.save(reload)
    expect(screen.text.value).toBe(view.text)
    expect(screen.savedText.value).toBe(view.text)
    expect(screen.error.value).toBe('Proposals are down.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.saving.value).toBe(false)

    reload.mockRejectedValueOnce(new Error('offline'))
    await screen.save(reload)
    expect(screen.error.value).toBe('Could not save the personality.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.saving.value).toBe(false)
    expect(screen.text.value).toBe(view.text)
  })
})
