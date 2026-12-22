import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMBED_PROVIDER_KEYS } from '#shared/settings'
import { ApiError, api } from '../app/utils/api'
import { useEmbeds, type EmbedItem } from '../app/composables/useEmbeds'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function embeds(over: { items?: EmbedItem[]; allowedProviders?: string[]; embedHosts?: string[]; embedAnyHost?: boolean } = {}) {
  return {
    items: over.items ?? [],
    allowedProviders: over.allowedProviders ?? ['vimeo', 'youtube', 'iframe'],
    embedHosts: over.embedHosts ?? [],
    embedAnyHost: over.embedAnyHost ?? false,
  }
}

const film: EmbedItem = { id: 'emb_1', provider: 'vimeo', name: 'Film', config: { videoId: '76979871' } }

afterEach(() => {
  apiMock.mockReset()
})

describe('useEmbeds', () => {
  it('loads embeds, keeps a provider that is still allowed, and applies the host list', async () => {
    const screen = useEmbeds()
    expect(screen.loading.value).toBe(true)
    expect(screen.busy.value).toBe(false)
    expect(screen.items.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.name.value).toBe('')
    expect(screen.input.value).toBe('')
    expect(screen.provider.value).toBe('vimeo')
    expect(screen.allowedProviders.value).toEqual([...EMBED_PROVIDER_KEYS])
    screen.provider.value = 'iframe'
    screen.input.value = 'https://example.com/signup'
    screen.error.value = 'Earlier problem.'
    expect(screen.resolved.value?.ok).toBe(false)

    let resolveLoad: (value: ReturnType<typeof embeds>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([])
    expect(screen.provider.value).toBe('iframe')

    const widget: EmbedItem = { id: 'emb_2', provider: 'iframe', name: 'Widget', config: { url: 'https://example.com/signup' } }
    resolveLoad(embeds({ items: [widget], allowedProviders: ['iframe', 'vimeo'], embedHosts: ['example.com'] }))
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/embeds')
    expect(screen.items.value).toEqual([widget])
    expect(screen.allowedProviders.value).toEqual(['iframe', 'vimeo'])
    expect(screen.provider.value).toBe('iframe')
    expect(screen.input.value).toBe('https://example.com/signup')
    expect(screen.resolved.value?.ok).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('switches to the first allowed provider, and leaves the current one when none are allowed', async () => {
    const screen = useEmbeds()
    screen.provider.value = 'iframe'
    apiMock.mockResolvedValueOnce(embeds({ allowedProviders: ['youtube', 'vimeo'], embedAnyHost: true }))
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/embeds')
    expect(screen.provider.value).toBe('youtube')
    expect(screen.allowedProviders.value).toEqual(['youtube', 'vimeo'])
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')

    screen.provider.value = 'vimeo'
    apiMock.mockResolvedValueOnce(embeds({ allowedProviders: [] }))
    await screen.load()
    expect(screen.provider.value).toBe('vimeo')
    expect(screen.allowedProviders.value).toEqual([])
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const screen = useEmbeds()
    apiMock.mockResolvedValueOnce(embeds({ items: [film], allowedProviders: ['youtube'] }))
    await screen.load()
    expect(screen.provider.value).toBe('youtube')

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Embeds are down.'))
    await screen.load()
    expect(screen.error.value).toBe('Embeds are down.')
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([film])
    expect(screen.allowedProviders.value).toEqual(['youtube'])
    expect(screen.provider.value).toBe('youtube')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load embeds.')
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([film])
    expect(screen.provider.value).toBe('youtube')
  })

  it('does not add until the name and the input are both usable', async () => {
    const screen = useEmbeds()
    screen.error.value = 'keep'
    screen.name.value = '   '
    screen.provider.value = 'vimeo'
    screen.input.value = '76979871'
    await screen.add()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('keep')
    expect(screen.busy.value).toBe(false)
    expect(screen.name.value).toBe('   ')
    expect(screen.input.value).toBe('76979871')

    screen.name.value = 'Film'
    screen.input.value = '  '
    await screen.add()
    expect(screen.resolved.value).toBeNull()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.name.value).toBe('Film')

    screen.input.value = 'not a video'
    await screen.add()
    expect(screen.resolved.value?.ok).toBe(false)
    expect(apiMock).not.toHaveBeenCalled()

    screen.provider.value = 'iframe'
    screen.input.value = 'https://example.com/signup'
    screen.name.value = 'Widget'
    await screen.add()
    expect(screen.resolved.value?.ok).toBe(false)
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('keep')
    expect(screen.busy.value).toBe(false)
    expect(screen.name.value).toBe('Widget')
    expect(screen.input.value).toBe('https://example.com/signup')
  })

  it('posts the trimmed name and the input as typed, then reloads the list', async () => {
    const screen = useEmbeds()
    screen.provider.value = 'vimeo'
    screen.name.value = '  Film  '
    screen.input.value = '  76979871  '
    screen.error.value = 'old'
    let resolvePost: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
    apiMock.mockResolvedValueOnce(embeds({ items: [film] }))
    const pending = screen.add()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.name.value).toBe('  Film  ')
    expect(screen.input.value).toBe('  76979871  ')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/embeds', {
      method: 'POST',
      body: { provider: 'vimeo', name: 'Film', config: { videoId: '  76979871  ' } },
    })
    resolvePost({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/embeds')
    expect(screen.items.value).toEqual([film])
    expect(screen.name.value).toBe('')
    expect(screen.input.value).toBe('')
    expect(screen.organizationId.value).toBe('')
    expect(screen.provider.value).toBe('vimeo')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when an add fails, and a plain line for anything else', async () => {
    const screen = useEmbeds()
    screen.items.value = [film]
    screen.provider.value = 'vimeo'
    screen.name.value = 'Film'
    screen.input.value = '76979871'
    screen.error.value = 'old'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That name is taken.'))
    await screen.add()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/embeds', {
      method: 'POST',
      body: { provider: 'vimeo', name: 'Film', config: { videoId: '76979871' } },
    })
    expect(screen.error.value).toBe('That name is taken.')
    expect(screen.name.value).toBe('Film')
    expect(screen.input.value).toBe('76979871')
    expect(screen.items.value).toEqual([film])
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.add()
    expect(screen.error.value).toBe('Could not add that embed.')
    expect(screen.name.value).toBe('Film')
    expect(screen.input.value).toBe('76979871')
    expect(screen.items.value).toEqual([film])
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('deletes an embed and reloads the list', async () => {
    const screen = useEmbeds()
    screen.items.value = [film]
    screen.error.value = 'old'
    let resolveDelete: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveDelete = resolve }))
    apiMock.mockResolvedValueOnce(embeds())
    const pending = screen.remove(film)
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([film])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/embeds/emb_1', { method: 'DELETE' })
    resolveDelete({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/embeds')
    expect(screen.items.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when a delete fails, and a plain line for anything else', async () => {
    const screen = useEmbeds()
    screen.items.value = [film]
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That embed is already gone.'))
    await screen.remove(film)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/embeds/emb_1', { method: 'DELETE' })
    expect(screen.error.value).toBe('That embed is already gone.')
    expect(screen.items.value).toEqual([film])
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.remove(film)
    expect(screen.error.value).toBe('Could not delete that embed.')
    expect(screen.items.value).toEqual([film])
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('posts a Raise form id with the organisation id', async () => {
    const screen = useEmbeds()
    screen.provider.value = 'virtuous_raise'
    screen.name.value = 'Raise form'
    screen.input.value = '36fcf9de-35e9-4677-a1dc-028df57e538d'
    screen.organizationId.value = '41058'
    apiMock.mockResolvedValueOnce({})
    apiMock.mockResolvedValueOnce(embeds({ allowedProviders: ['virtuous_raise'] }))
    await screen.add()
    expect(apiMock).toHaveBeenCalledWith('/embeds', {
      method: 'POST',
      body: { provider: 'virtuous_raise', name: 'Raise form', config: { formId: '36fcf9de-35e9-4677-a1dc-028df57e538d', organizationId: '41058', kind: 'donation' } },
    })
    expect(screen.organizationId.value).toBe('')
    expect(screen.formKind.value).toBe('donation')
  })

  it('patches a Raise form kind', async () => {
    const screen = useEmbeds()
    const item = { id: 'emb_raise', provider: 'virtuous_raise', name: 'Newsletter', config: { formId: '36fcf9de-35e9-4677-a1dc-028df57e538d', organizationId: '41058', kind: 'donation' } }
    apiMock.mockResolvedValueOnce({})
    apiMock.mockResolvedValueOnce(embeds({ items: [{ ...item, config: { ...item.config, kind: 'lead' } }], allowedProviders: ['virtuous_raise'] }))
    await screen.setKind(item, 'lead')
    expect(apiMock).toHaveBeenCalledWith('/embeds/emb_raise', {
      method: 'PATCH',
      body: { kind: 'lead', reason: 'Set the Raise form kind in Forms and embeds.' },
    })
    expect(screen.items.value[0]?.config.kind).toBe('lead')
  })
})
