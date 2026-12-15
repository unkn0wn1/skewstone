import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useTemplatesList, type TemplateItem } from '../app/composables/useTemplatesList'

const { navigateTo } = vi.hoisted(() => ({ navigateTo: vi.fn(async () => {}) }))

vi.mock('nuxt/app', () => ({ navigateTo }))

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const campaign: TemplateItem = {
  id: 'tpl_1',
  key: 'campaign',
  label: 'Campaign',
  state: 'published',
  live: true,
  hasUnpublishedChanges: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const standard: TemplateItem = {
  id: 'tpl_2',
  key: 'standard',
  label: 'Standard',
  state: 'draft',
  live: false,
  hasUnpublishedChanges: true,
  updatedAt: '2026-02-01T00:00:00.000Z',
}

afterEach(() => {
  navigateTo.mockReset()
  apiMock.mockReset()
})

describe('useTemplatesList', () => {
  it('loads the page types', async () => {
    apiMock.mockResolvedValueOnce({ items: [campaign, standard] })
    const screen = useTemplatesList()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.creating.value).toBe(false)
    expect(screen.newLabel.value).toBe('')
    expect(screen.newKey.value).toBe('')

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/templates')
    expect(screen.items.value).toEqual([campaign, standard])
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('stays loading until the list returns, and clears an earlier error while it waits', async () => {
    let resolveList: (value: { items: TemplateItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const screen = useTemplatesList()
    screen.error.value = 'Earlier problem.'
    screen.items.value = [campaign]

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([campaign])
    resolveList({ items: [campaign, standard] })
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([campaign, standard])
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/templates')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    const screen = useTemplatesList()
    await screen.load()
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.items.value).toEqual([])
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce({ items: [campaign] })
    await screen.load()
    expect(screen.items.value).toEqual([campaign])
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load page types.')
    expect(screen.items.value).toEqual([campaign])
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/templates')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/templates')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/templates')
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('does not post until the name and the key have text', async () => {
    const screen = useTemplatesList()
    screen.error.value = 'keep'
    await screen.create()
    screen.newLabel.value = '   '
    screen.newKey.value = 'campaign'
    await screen.create()
    screen.newLabel.value = 'Campaign'
    screen.newKey.value = '  '
    await screen.create()
    expect(apiMock).not.toHaveBeenCalled()
    expect(navigateTo).not.toHaveBeenCalled()
    expect(screen.creating.value).toBe(false)
    expect(screen.error.value).toBe('keep')
    expect(screen.newLabel.value).toBe('Campaign')
    expect(screen.newKey.value).toBe('  ')
  })

  it('posts the trimmed key and name, then opens the new page type', async () => {
    apiMock.mockResolvedValueOnce({ id: 'tpl_9' })
    const screen = useTemplatesList()
    screen.items.value = [campaign]
    screen.newLabel.value = '  Campaign Page  '
    screen.newKey.value = '  Campaign-Page  '
    screen.error.value = 'old'

    const pending = screen.create()

    expect(screen.creating.value).toBe(true)
    expect(screen.error.value).toBe('')
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/templates', {
      method: 'POST',
      body: {
        key: 'campaign-page',
        rules: { label: 'Campaign Page', allowedBlocks: ['RichText'], requiredBlocks: [], startingBlocks: [] },
      },
    })
    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith('/templates/tpl_9')
    expect(screen.creating.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([campaign])
    expect(screen.newLabel.value).toBe('  Campaign Page  ')
    expect(screen.newKey.value).toBe('  Campaign-Page  ')
  })

  it('shows the server message when a create fails, and a plain line for anything else', async () => {
    const screen = useTemplatesList()
    screen.newLabel.value = 'Campaign'
    screen.newKey.value = 'Campaign'
    screen.items.value = [campaign]
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'That key is already in use.'))
    await screen.create()
    expect(apiMock).toHaveBeenCalledWith('/templates', {
      method: 'POST',
      body: {
        key: 'campaign',
        rules: { label: 'Campaign', allowedBlocks: ['RichText'], requiredBlocks: [], startingBlocks: [] },
      },
    })
    expect(screen.error.value).toBe('That key is already in use.')
    expect(screen.creating.value).toBe(false)
    expect(navigateTo).not.toHaveBeenCalled()
    expect(screen.items.value).toEqual([campaign])
    expect(screen.newLabel.value).toBe('Campaign')
    expect(screen.newKey.value).toBe('Campaign')
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.create()
    expect(screen.error.value).toBe('Could not create that page type.')
    expect(screen.creating.value).toBe(false)
    expect(navigateTo).not.toHaveBeenCalled()
    expect(screen.newLabel.value).toBe('Campaign')
    expect(screen.newKey.value).toBe('Campaign')
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
