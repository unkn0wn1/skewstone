import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'
import { ApiError, api } from '../app/utils/api'
import { useNewSite, type NewSiteCreated } from '../app/composables/useNewSite'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const scopes: EffectScope[] = []

const made: NewSiteCreated = {
  siteId: 'site_1',
  slug: 'harbour',
  drafts: [{ path: '/about', title: 'About', checks: [{ message: 'Add a title.' }] }],
}

function screenOf() {
  const onCreated = vi.fn()
  const scope = effectScope()
  scopes.push(scope)
  return { onCreated, screen: scope.run(() => useNewSite(onCreated))! }
}

afterEach(() => {
  while (scopes.length) scopes.pop()?.stop()
  apiMock.mockReset()
})

describe('useNewSite', () => {
  it('starts blank', () => {
    const { screen } = screenOf()
    expect(screen.name.value).toBe('')
    expect(screen.slug.value).toBe('')
    expect(screen.slugTouched.value).toBe(false)
    expect(screen.kit.value).toBe('')
    expect(screen.includePages.value).toBe(true)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.created.value).toBeNull()
  })

  it('fills the address from the name until the address is edited, and fills the name from the kit until it is edited', async () => {
    const { screen } = screenOf()
    screen.name.value = 'Harbour Food Bank'
    await nextTick()
    expect(screen.slug.value).toBe('harbour-food-bank')

    screen.slugTouched.value = true
    screen.slug.value = 'harbour'
    screen.name.value = 'Harbour Trust'
    await nextTick()
    expect(screen.slug.value).toBe('harbour')

    screen.slugTouched.value = false
    screen.name.value = ''
    screen.kit.value = 'lumenvale'
    await nextTick()
    expect(screen.name.value).toBe('Lumenvale Group')
    expect(screen.slug.value).toBe('lumenvale-group')

    screen.kit.value = 'haven'
    await nextTick()
    expect(screen.name.value).toBe('Haven')
    expect(screen.slug.value).toBe('haven')

    screen.name.value = 'Harbour Trust'
    await nextTick()
    screen.kit.value = 'ledger'
    await nextTick()
    expect(screen.name.value).toBe('Harbour Trust')
    expect(screen.slug.value).toBe('harbour-trust')

    screen.kit.value = ''
    await nextTick()
    expect(screen.name.value).toBe('Harbour Trust')
    expect(screen.slug.value).toBe('harbour-trust')
  })

  it('posts the name and leaves out an empty address and a kit', async () => {
    const { screen, onCreated } = screenOf()
    screen.slugTouched.value = true
    screen.name.value = 'Harbour Food Bank'
    screen.slug.value = ''
    screen.includePages.value = false
    apiMock.mockResolvedValueOnce({ siteId: 'site_1', slug: 'harbour-food-bank' })
    await screen.create()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/sites', {
      method: 'POST',
      body: { name: 'Harbour Food Bank', slug: undefined },
    })
    const body = (apiMock.mock.calls[0]?.[1] as { body: Record<string, unknown> }).body
    expect(body).not.toHaveProperty('kit')
    expect(body).not.toHaveProperty('content')
    expect(onCreated).toHaveBeenCalledTimes(1)
  })

  it('posts the typed address and the kit, including starter pages only when they are selected', async () => {
    const { screen } = screenOf()
    screen.slugTouched.value = true
    screen.name.value = '  Harbour Trust  '
    screen.slug.value = '  harbour  '
    screen.kit.value = 'lumenvale'
    screen.includePages.value = false
    apiMock.mockResolvedValueOnce(made)
    await screen.create()
    expect(apiMock).toHaveBeenCalledWith('/sites', {
      method: 'POST',
      body: { name: '  Harbour Trust  ', slug: '  harbour  ', kit: 'lumenvale', content: false },
    })

    screen.slugTouched.value = true
    screen.name.value = 'Harbour Trust'
    screen.slug.value = 'harbour'
    screen.kit.value = 'haven'
    screen.includePages.value = true
    apiMock.mockResolvedValueOnce({ siteId: 'site_2', slug: 'harbour' })
    await screen.create()
    expect(apiMock).toHaveBeenLastCalledWith('/sites', {
      method: 'POST',
      body: { name: 'Harbour Trust', slug: 'harbour', kit: 'haven', content: true },
    })
  })

  it('stores the new site, clears the form, and tells the page once the request succeeds', async () => {
    const { screen, onCreated } = screenOf()
    screen.slugTouched.value = true
    screen.name.value = 'Harbour Trust'
    screen.slug.value = 'harbour'
    screen.kit.value = 'lumenvale'
    screen.includePages.value = false
    screen.error.value = 'Earlier problem.'
    let resolveCreate: (value: NewSiteCreated) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveCreate = resolve }))

    const pending = screen.create()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.name.value).toBe('Harbour Trust')
    expect(screen.slug.value).toBe('harbour')
    expect(screen.slugTouched.value).toBe(true)
    expect(screen.kit.value).toBe('lumenvale')
    expect(screen.includePages.value).toBe(false)
    expect(screen.created.value).toBeNull()
    expect(onCreated).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/sites', {
      method: 'POST',
      body: { name: 'Harbour Trust', slug: 'harbour', kit: 'lumenvale', content: false },
    })

    onCreated.mockImplementation(() => {
      expect(screen.created.value).toEqual(made)
      expect(screen.name.value).toBe('')
      expect(screen.slug.value).toBe('')
      expect(screen.slugTouched.value).toBe(false)
      expect(screen.kit.value).toBe('')
      expect(screen.includePages.value).toBe(true)
      expect(screen.error.value).toBe('')
      expect(screen.busy.value).toBe(true)
    })
    resolveCreate(made)
    await pending
    expect(onCreated).toHaveBeenCalledTimes(1)
    expect(screen.created.value).toEqual(made)
    expect(screen.name.value).toBe('')
    expect(screen.slug.value).toBe('')
    expect(screen.slugTouched.value).toBe(false)
    expect(screen.kit.value).toBe('')
    expect(screen.includePages.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when creating fails, and a plain line for anything else', async () => {
    const { screen, onCreated } = screenOf()
    screen.created.value = made
    screen.slugTouched.value = true
    screen.name.value = 'Harbour Trust'
    screen.slug.value = 'harbour'
    screen.kit.value = 'lumenvale'
    screen.includePages.value = false
    screen.error.value = 'Earlier problem.'

    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Only a platform operator can create sites.'))
    await screen.create()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/sites', {
      method: 'POST',
      body: { name: 'Harbour Trust', slug: 'harbour', kit: 'lumenvale', content: false },
    })
    expect(screen.error.value).toBe('Only a platform operator can create sites.')
    expect(screen.created.value).toEqual(made)
    expect(screen.name.value).toBe('Harbour Trust')
    expect(screen.slug.value).toBe('harbour')
    expect(screen.slugTouched.value).toBe(true)
    expect(screen.kit.value).toBe('lumenvale')
    expect(screen.includePages.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(onCreated).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.create()
    expect(screen.error.value).toBe('Could not create the site.')
    expect(screen.created.value).toEqual(made)
    expect(screen.name.value).toBe('Harbour Trust')
    expect(screen.slug.value).toBe('harbour')
    expect(screen.kit.value).toBe('lumenvale')
    expect(screen.includePages.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(onCreated).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
