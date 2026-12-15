import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { readAiAvailable } from '../app/utils/ai-status'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

afterEach(() => {
  apiMock.mockReset()
})

describe('readAiAvailable', () => {
  it('says whether the assistant is available', async () => {
    apiMock.mockResolvedValueOnce({ available: true })
    expect(await readAiAvailable()).toBe(true)
    expect(apiMock).toHaveBeenCalledWith('/ai/status')
    apiMock.mockResolvedValueOnce({ available: false })
    expect(await readAiAvailable()).toBe(false)
  })

  it('treats any failure as off', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Off.'))
    expect(await readAiAvailable()).toBe(false)
    apiMock.mockRejectedValueOnce(new Error('offline'))
    expect(await readAiAvailable()).toBe(false)
  })
})
