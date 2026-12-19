import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../app/utils/api'
import { collectPageChoices, usePageChoices } from '../app/composables/usePageChoices'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

beforeEach(() => {
  apiMock.mockReset()
})

describe('page choices', () => {
  it('walks every page when the list is longer than one response', async () => {
    const first = Array.from({ length: 100 }, (_, index) => ({ id: `p${index}`, title: `T${index}`, path: `/p${index}`, template: 'standard' }))
    apiMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/templates')) return { items: [{ key: 'standard', label: 'Standard' }] }
      if (path.includes('page=2')) return { items: [{ id: 'last', title: 'Last', path: null, template: 'story' }, { id: 'tail', title: 'Tail', path: '/tail', template: 'story' }], total: 102 }
      return { items: first, total: 102 }
    })
    const choices = usePageChoices()
    await choices.load()
    expect(choices.pages.value).toHaveLength(101)
    expect(choices.pages.value.at(-1)).toMatchObject({ id: 'tail', path: '/tail' })
    expect(choices.pages.value.some((page) => page.id === 'last')).toBe(false)
  })

  it('stops when a page comes back empty', async () => {
    const found = await collectPageChoices(async () => ({ items: [], total: 10 }))
    expect(found).toEqual([])
  })
})
