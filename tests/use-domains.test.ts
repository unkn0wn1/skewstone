import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useDomains, type DomainList } from '../app/composables/useDomains'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const list: DomainList = {
  provider: 'manual',
  editable: true,
  operatorConfirms: true,
  domains: [
    {
      id: 'dom_1',
      hostname: 'www.example.org',
      kind: 'custom',
      role: 'redirect',
      status: 'pending',
      reason: null,
      records: [{ type: 'CNAME', name: 'www.example.org', value: 'site.example', note: 'Points the name here.' }],
    },
  ],
}

const live: DomainList = {
  ...list,
  domains: [{ ...list.domains[0]!, status: 'active', role: 'primary', records: [] }],
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useDomains', () => {
  it('loads the domain list', async () => {
    apiMock.mockResolvedValueOnce(list)
    const screen = useDomains()
    expect(screen.data.value).toBeNull()
    expect(screen.hostname.value).toBe('')
    expect(screen.busy.value).toBe(false)

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/domains')
    expect(screen.data.value).toEqual(list)
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('stays busy until the list returns, and clears an earlier error while it waits', async () => {
    let resolveList: (value: DomainList) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const screen = useDomains()
    screen.error.value = 'Earlier problem.'

    const pending = screen.load()

    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.data.value).toBeNull()
    resolveList(list)
    await pending
    expect(screen.busy.value).toBe(false)
    expect(screen.data.value).toEqual(list)
  })

  it('shows the server message when the list fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You cannot manage domains.'))
    const screen = useDomains()
    await screen.load()
    expect(screen.data.value).toBeNull()
    expect(screen.error.value).toBe('You cannot manage domains.')
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce(list)
    await screen.load()
    expect(screen.data.value).toEqual(list)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.data.value).toEqual(list)
    expect(screen.busy.value).toBe(false)
  })

  it('posts primary, confirm, remove and fail without changing the address being typed', async () => {
    apiMock.mockResolvedValueOnce(live).mockResolvedValueOnce(live).mockResolvedValueOnce(list).mockResolvedValueOnce(list)
    const screen = useDomains()
    screen.hostname.value = 'next.example.org'

    await screen.change({ change: 'primary', id: 'dom_1' })
    await screen.change({ change: 'confirm', id: 'dom_1' })
    await screen.change({ change: 'remove', id: 'dom_1' })
    await screen.change({ change: 'fail', id: 'dom_1', reason: 'DNS records not found' })

    expect(apiMock).toHaveBeenNthCalledWith(1, '/domains', { method: 'POST', body: { change: 'primary', id: 'dom_1' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/domains', { method: 'POST', body: { change: 'confirm', id: 'dom_1' } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/domains', { method: 'POST', body: { change: 'remove', id: 'dom_1' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/domains', { method: 'POST', body: { change: 'fail', id: 'dom_1', reason: 'DNS records not found' } })
    expect(screen.data.value).toEqual(list)
    expect(screen.hostname.value).toBe('next.example.org')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when a change fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'That address is already primary.'))
    const screen = useDomains()
    screen.data.value = list
    screen.hostname.value = 'next.example.org'
    await screen.change({ change: 'primary', id: 'dom_1' })
    expect(screen.error.value).toBe('That address is already primary.')
    expect(screen.data.value).toEqual(list)
    expect(screen.hostname.value).toBe('next.example.org')
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.change({ change: 'confirm', id: 'dom_1' })
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.data.value).toEqual(list)
    expect(screen.busy.value).toBe(false)
  })

  it('adds the typed address and clears the input when that succeeds', async () => {
    apiMock.mockResolvedValueOnce(list)
    const screen = useDomains()
    screen.hostname.value = 'www.example.org'
    screen.error.value = 'Earlier problem.'

    await screen.add()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/domains', { method: 'POST', body: { change: 'add', hostname: 'www.example.org' } })
    expect(screen.hostname.value).toBe('')
    expect(screen.data.value).toEqual(list)
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('keeps the typed address when add fails, then clears it once a later add succeeds', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That address is already on this site.'))
    const screen = useDomains()
    screen.hostname.value = 'www.example.org'
    screen.data.value = list

    await screen.add()

    expect(apiMock).toHaveBeenCalledWith('/domains', { method: 'POST', body: { change: 'add', hostname: 'www.example.org' } })
    expect(screen.error.value).toBe('That address is already on this site.')
    expect(screen.hostname.value).toBe('www.example.org')
    expect(screen.data.value).toEqual(list)
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.add()
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.hostname.value).toBe('www.example.org')
    expect(screen.data.value).toEqual(list)
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce(live)
    await screen.add()
    expect(apiMock).toHaveBeenLastCalledWith('/domains', { method: 'POST', body: { change: 'add', hostname: 'www.example.org' } })
    expect(screen.hostname.value).toBe('')
    expect(screen.data.value).toEqual(live)
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })
})
