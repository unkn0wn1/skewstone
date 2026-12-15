import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useRenderedPage, type RenderedPageResult } from '../app/composables/useRenderedPage'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const docBody = { doc: { title: 'Home' }, pageId: 'pg_1', path: '/home' }
const partBody = { parts: [{ partId: 'sp_1', doc: { message: 'Hello' } }] }

afterEach(() => {
  apiMock.mockReset()
})

describe('useRenderedPage', () => {
  it('posts the endpoint and body, and returns the html apart from the other fields', async () => {
    const screen = useRenderedPage()
    expect(screen.error.value).toBe('')
    screen.error.value = 'Earlier problem.'

    let resolvePost: (value: { html: string; menuUse: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
    const pending = screen.render('/preview/render', docBody)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview/render', { method: 'POST', body: docBody })
    expect(screen.error.value).toBe('Earlier problem.')

    resolvePost({ html: '<p>Home</p>', menuUse: 'header' })
    const drawn: RenderedPageResult | null = await pending
    expect(drawn).toEqual({ html: '<p>Home</p>', meta: { menuUse: 'header' } })
    expect(drawn?.meta).not.toHaveProperty('html')
    expect(screen.error.value).toBe('')
  })

  it('posts whatever endpoint and body it is given, and an html-only response has an empty meta', async () => {
    const screen = useRenderedPage()
    screen.error.value = 'The CSS on line 4 is not valid.'
    apiMock.mockResolvedValueOnce({ html: '<header></header>' })
    await expect(screen.render('/preview/site-part', partBody)).resolves.toEqual({ html: '<header></header>', meta: {} })
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview/site-part', { method: 'POST', body: partBody })
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when the preview fails, and a plain line for anything else', async () => {
    const screen = useRenderedPage()
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'The CSS on line 4 is not valid.'))
    await expect(screen.render('/preview/render', docBody)).resolves.toBeNull()
    expect(apiMock).toHaveBeenCalledWith('/preview/render', { method: 'POST', body: docBody })
    expect(screen.error.value).toBe('The CSS on line 4 is not valid.')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await expect(screen.render('/preview/component', { type: 'hero' })).resolves.toBeNull()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview/component', { method: 'POST', body: { type: 'hero' } })
    expect(screen.error.value).toBe('The preview could not be updated.')

    apiMock.mockResolvedValueOnce({ html: '<p>Ok</p>', warnings: ['loose'] })
    await expect(screen.render('/preview/render', docBody)).resolves.toEqual({ html: '<p>Ok</p>', meta: { warnings: ['loose'] } })
    expect(screen.error.value).toBe('')
  })
})
