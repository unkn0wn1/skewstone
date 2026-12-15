import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CHECK_LEVELS } from '#shared/choices'
import { ApiError, api } from '../app/utils/api'
import { useChoicesSettings } from '../app/composables/useChoicesSettings'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function settings(choices: Record<string, unknown> = {}, rebuilding?: boolean) {
  return { settings: { choices }, rebuilding }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useChoicesSettings', () => {
  it('loads stored choices over the defaults', async () => {
    apiMock.mockResolvedValueOnce(settings({
      checks: { altText: 'warn', pageTypeRules: 'warn' },
      customCode: true,
      headHtml: '<script src="https://example.com/widget.js" defer></script>',
    }))
    const screen = useChoicesSettings()
    expect(screen.loading.value).toBe(true)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.levels.value).toEqual({ ...DEFAULT_CHECK_LEVELS, altText: 'warn', pageTypeRules: 'warn' })
    expect(screen.customCode.value).toBe(true)
    expect(screen.headHtml.value).toBe('<script src="https://example.com/widget.js" defer></script>')
  })

  it('fills defaults when choices, a check, custom code or the head snippet are missing', async () => {
    apiMock.mockResolvedValueOnce(settings())
    const missing = useChoicesSettings()
    await missing.load()
    expect(missing.levels.value).toEqual(DEFAULT_CHECK_LEVELS)
    expect(missing.customCode.value).toBe(false)
    expect(missing.headHtml.value).toBe('')

    apiMock.mockResolvedValueOnce(settings({ checks: { placeholders: 'off' }, headHtml: null }))
    const partial = useChoicesSettings()
    await partial.load()
    expect(partial.levels.value).toEqual({ ...DEFAULT_CHECK_LEVELS, placeholders: 'off' })
    expect(partial.customCode.value).toBe(false)
    expect(partial.headHtml.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    const screen = useChoicesSettings()
    screen.saved.value = 'Saved.'
    await screen.load()
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.loading.value).toBe(false)
    expect(screen.levels.value).toEqual(DEFAULT_CHECK_LEVELS)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load settings.')
    expect(screen.loading.value).toBe(false)
  })

  it('patches the checks, custom code and trimmed head snippet', async () => {
    const screen = useChoicesSettings()
    screen.levels.value = { ...DEFAULT_CHECK_LEVELS, pageTypeRules: 'warn', placeholders: 'off' }
    screen.customCode.value = true
    screen.headHtml.value = '  <script src="https://example.com/a.js"></script>  '
    screen.error.value = 'old'
    screen.saved.value = 'old'
    apiMock.mockResolvedValueOnce(settings({}, true))
    await screen.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        choices: {
          checks: { ...DEFAULT_CHECK_LEVELS, pageTypeRules: 'warn', placeholders: 'off' },
          customCode: true,
          headHtml: '<script src="https://example.com/a.js"></script>',
        },
      },
    })
    expect(screen.saved.value).toBe('Saved. Updating the live site now.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.levels.value.pageTypeRules).toBe('warn')

    apiMock.mockResolvedValueOnce(settings({}))
    screen.headHtml.value = '   '
    screen.customCode.value = false
    await screen.save()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings', {
      method: 'PATCH',
      body: {
        choices: {
          checks: { ...DEFAULT_CHECK_LEVELS, pageTypeRules: 'warn', placeholders: 'off' },
          customCode: false,
          headHtml: null,
        },
      },
    })
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.saving.value).toBe(false)
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useChoicesSettings()
    screen.headHtml.value = '<script></script>'
    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That snippet is too long.'))
    await screen.save()
    expect(screen.error.value).toBe('That snippet is too long.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.headHtml.value).toBe('<script></script>')
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save()
    expect(screen.error.value).toBe('Could not save settings.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
  })
})
