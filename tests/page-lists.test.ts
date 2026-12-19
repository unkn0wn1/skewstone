import { describe, expect, it } from 'vitest'
import { CORE_BLOCKS, STARTER_BLOCKS } from '../shared/blocks/library'
import { pageListPropsSchema, queryPageList, type PageListEntry, type PageListProps } from '../shared/page-lists'

const clock = { instant: new Date('2026-12-19T15:00:00.000Z'), timeZone: 'UTC' }

function entry(patch: Partial<PageListEntry> & Pick<PageListEntry, 'id' | 'path' | 'title'>): PageListEntry {
  return {
    pageType: 'standard',
    description: null,
    imageId: null,
    date: null,
    tags: [],
    hideFromLists: false,
    noindex: false,
    ...patch,
  }
}

function props(patch: Partial<PageListProps> & Pick<PageListProps, 'source' | 'sort'>): PageListProps {
  return pageListPropsSchema.parse({ layout: 'cards', ...patch })
}

describe('page list query', () => {
  const catalog = [
    entry({ id: 'home', path: '/', title: 'Home' }),
    entry({ id: 'news', path: '/news', title: 'News', hideFromLists: true }),
    entry({ id: 'winter', path: '/news/winter', title: 'Winter', date: '2026-12-01', tags: ['winter'], description: 'Cold months', imageId: 'med_a' }),
    entry({ id: 'spring', path: '/news/spring', title: 'Spring', date: '2026-11-01', tags: ['spring'], noindex: true }),
    entry({ id: 'open', path: '/news/open-day', title: 'Open day', date: '2026-12-20', tags: ['winter'], imageId: 'med_b' }),
    entry({ id: 'today', path: '/news/today', title: 'Today', date: '2026-12-19' }),
    entry({ id: 'note', path: '/news/note', title: 'A note' }),
    entry({ id: 'story', path: '/stories/one', title: 'One story', pageType: 'story', date: '2026-10-01' }),
  ]

  it('includes nested pages, leaves the folder page out, and keeps a noindex page', () => {
    const cards = queryPageList(props({ source: { kind: 'folder', path: '/news' }, sort: 'title' }), catalog, 'list', clock)
    expect(cards.map((card) => card.id)).toEqual(['note', 'open', 'spring', 'today', 'winter'])
  })

  it('treats / as every page except the home page', () => {
    const cards = queryPageList(props({ source: { kind: 'folder', path: '/' }, sort: 'title', limit: 24 }), catalog, 'list', clock)
    expect(cards.map((card) => card.id)).not.toContain('home')
    expect(cards.map((card) => card.id)).toContain('story')
    expect(cards.map((card) => card.id)).not.toContain('news')
  })

  it('hides a page from a folder or a type, and still shows it when it is chosen', () => {
    const folder = queryPageList(props({ source: { kind: 'folder', path: '/' }, sort: 'title', limit: 24 }), catalog, 'list', clock)
    expect(folder.map((card) => card.id)).not.toContain('news')
    const typed = queryPageList(props({ source: { kind: 'type', pageType: 'standard' }, sort: 'title', limit: 24 }), catalog, 'list', clock)
    expect(typed.map((card) => card.id)).not.toContain('news')
    const chosen = queryPageList(props({ source: { kind: 'pages', pageIds: ['news', 'winter'] }, sort: 'manual' }), catalog, 'list', clock)
    expect(chosen.map((card) => card.id)).toEqual(['news', 'winter'])
  })

  it('filters a tag exactly, and only for a folder or a type', () => {
    const cards = queryPageList(props({ source: { kind: 'folder', path: '/news' }, sort: 'title', tag: 'winter' }), catalog, 'list', clock)
    expect(cards.map((card) => card.id)).toEqual(['open', 'winter'])
    expect(pageListPropsSchema.safeParse({ source: { kind: 'pages', pageIds: ['winter'] }, sort: 'manual', tag: 'winter' }).success).toBe(false)
  })

  it('puts pins first, keeps a pin on its until day, and counts pins in the limit', () => {
    const cards = queryPageList(
      props({
        source: { kind: 'folder', path: '/news' },
        sort: 'title',
        limit: 2,
        pins: [{ pageId: 'winter', until: '2026-12-19' }, { pageId: 'spring', until: '2026-12-18' }],
      }),
      catalog,
      'list',
      clock,
    )
    expect(cards.map((card) => card.id)).toEqual(['winter', 'note'])
  })

  it('drops undated pages from upcoming, and keeps a page dated today', () => {
    const cards = queryPageList(props({ source: { kind: 'folder', path: '/news' }, sort: 'newest', upcoming: true, limit: 24 }), catalog, 'list', clock)
    expect(cards.map((card) => card.id)).toEqual(['open', 'today'])
  })

  it('sorts dated pages first, then by title and path, and leaves the page itself out', () => {
    const newest = queryPageList(props({ source: { kind: 'folder', path: '/news' }, sort: 'newest', limit: 24 }), catalog, 'winter', clock)
    expect(newest.map((card) => card.id)).toEqual(['open', 'today', 'spring', 'note'])
    const oldest = queryPageList(props({ source: { kind: 'folder', path: '/news' }, sort: 'oldest', limit: 24 }), catalog, 'list', clock)
    expect(oldest.map((card) => card.id)).toEqual(['spring', 'winter', 'today', 'open', 'note'])
  })

  it('keeps chosen pages in the stored order', () => {
    const cards = queryPageList(props({ source: { kind: 'pages', pageIds: ['open', 'missing', 'winter'] }, sort: 'manual' }), catalog, 'list', clock)
    expect(cards.map((card) => card.id)).toEqual(['open', 'winter'])
  })

  it('drops a page with no image from overlay before the limit', () => {
    const cards = queryPageList(props({ source: { kind: 'folder', path: '/news' }, sort: 'title', layout: 'overlay', limit: 3 }), catalog, 'list', clock)
    expect(cards.map((card) => card.id)).toEqual(['open', 'winter'])
  })

  it('uses the description, the date in words, and the path', () => {
    const [card] = queryPageList(props({ source: { kind: 'pages', pageIds: ['winter'] }, sort: 'manual' }), catalog, 'list', clock)
    expect(card).toMatchObject({ title: 'Winter', text: 'Cold months', label: '1 December 2026', href: '/news/winter', imageId: 'med_a' })
  })

  it('rejects manual order on a folder and any other order on chosen pages', () => {
    expect(pageListPropsSchema.safeParse({ source: { kind: 'folder', path: '/news' }, sort: 'manual' }).success).toBe(false)
    expect(pageListPropsSchema.safeParse({ source: { kind: 'pages', pageIds: ['winter'] }, sort: 'newest' }).success).toBe(false)
  })

  it('is a core block and stays off the all-blocks golden', () => {
    const block = CORE_BLOCKS.find((item) => item.type === 'PageList')
    expect(block?.tier).toBe('core')
    expect(STARTER_BLOCKS.map((item) => item.type)).not.toContain('PageList')
  })
})
