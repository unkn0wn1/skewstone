import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { richTextFromParagraphs } from '../shared/richtext'
import { SEARCH_INDEX_MAX_BYTES, SEARCH_JS_GZIP_MAX_BYTES, SEARCH_PAGE_TEXT_MAX_BYTES } from '../shared/budgets'
import { SEARCH_JS } from '../server/theme/search-js'
import { buildSearchIndex, pageHasSearch, rankSearch, searchSnippet, searchTargetPath, SearchIndexTooBig, tokenize } from '../shared/search-index'

const story = { id: 'b_story', type: 'RichText', v: 1, props: { content: richTextFromParagraphs(['The spaniel needs a home.']) } }

function page(over: Record<string, unknown> = {}) {
  return {
    path: '/about',
    locale: 'en',
    title: 'About',
    description: 'Who we are.',
    blocks: [story],
    noindex: false,
    hideFromSearch: false,
    isSystem: false,
    ...over,
  }
}

describe('search index', () => {
  it('tokenizes words and skips a one-letter word', () => {
    expect(tokenize('A dog’s-home!')).toEqual(['dog’s-home'])
    expect(tokenize('  ')).toEqual([])
  })

  it('finds dogs when the visitor types dog', () => {
    const index = {
      v: 1 as const,
      pages: [{ path: '/dogs', title: 'Dogs', description: '', text: '' }],
    }
    expect(rankSearch(index, 'dog').map((hit) => hit.path)).toEqual(['/dogs'])
    expect(rankSearch(index, 'dgo')).toEqual([])
    expect(rankSearch(index, 'puppy')).toEqual([])
  })

  it('ranks a title above a description and returns nothing for an empty query or an unknown index', () => {
    const index = {
      v: 1 as const,
      pages: [
        { path: '/dogs', title: 'Dogs', description: '', text: 'cats' },
        { path: '/cats', title: 'Cats', description: 'dogs nearby', text: '' },
      ],
    }
    expect(rankSearch(index, 'dogs').map((hit) => hit.path)).toEqual(['/dogs', '/cats'])
    expect(rankSearch(index, '   ')).toEqual([])
    expect(rankSearch({ v: 2, pages: index.pages }, 'dogs')).toEqual([])
    const described = index.pages[1]
    if (!described) throw new Error('missing page')
    expect(searchSnippet(described, 'dogs')).toContain('dogs')
  })

  it('keeps twenty hits at most', () => {
    const pages = Array.from({ length: 25 }, (_, i) => ({ path: `/p${String(i).padStart(2, '0')}`, title: `Dogs ${i}`, description: '', text: '' }))
    expect(rankSearch({ v: 1, pages }, 'dogs')).toHaveLength(20)
  })

  it('leaves out system pages, noindex pages, hidden pages, the search section and raw custom HTML', () => {
    const index = buildSearchIndex([
      page(),
      page({ path: '/secret', title: 'Secret', isSystem: true }),
      page({ path: '/thanks', title: 'Thanks', noindex: true }),
      page({ path: '/staff', title: 'Staff', hideFromSearch: true }),
      page({
        path: '/find',
        title: 'Find',
        description: '',
        blocks: [
          { id: 'b_find', type: 'Search', v: 1, props: { heading: 'Search this site' } },
          { id: 'b_html', type: 'CustomHtml', v: 1, props: { label: 'Widget', html: '<p>SECRET_WIDGET</p>' } },
          story,
        ],
      }),
    ], { med_dog: { alt: 'A spaniel in a blanket', decorative: false } })
    const find = index.pages.find((row) => row.path === '/find')
    expect(index.pages.map((row) => row.path)).toEqual(['/about', '/find'])
    expect(find?.text).toContain('spaniel needs a home')
    expect(find?.text).toContain('Widget')
    expect(find?.text).not.toContain('Search this site')
    expect(find?.text).not.toContain('SECRET_WIDGET')
    expect(find?.locale).toBe('en')
  })

  it('uses a photo alt when the picture is not decorative', () => {
    const blocks = [{ id: 'b_img', type: 'Image', v: 1, props: { image: { media: 'med_dog', alt: 'A spaniel' } } }]
    const shown = buildSearchIndex([page({ blocks })], { med_dog: { alt: 'Library alt', decorative: false } })
    const hidden = buildSearchIndex([page({ blocks: [{ id: 'b_img', type: 'Image', v: 1, props: { image: { media: 'med_dog', alt: 'A spaniel' } } }] })], { med_dog: { alt: 'Library alt', decorative: true } })
    expect(shown.pages[0]?.text).toContain('A spaniel')
    expect(hidden.pages[0]?.text).not.toContain('spaniel')
  })

  it('caps body text on a character boundary and refuses an index over the limit', () => {
    const huge = 'é'.repeat(SEARCH_PAGE_TEXT_MAX_BYTES)
    const capped = buildSearchIndex([page({ blocks: [{ id: 'b_t', type: 'RichText', v: 1, props: { content: richTextFromParagraphs([huge]) } }] })])
    expect(Buffer.byteLength(capped.pages[0]?.text ?? '', 'utf8')).toBeLessThanOrEqual(SEARCH_PAGE_TEXT_MAX_BYTES)
    expect(capped.pages[0]?.text.endsWith('é')).toBe(true)
    const many = Array.from({ length: 12_000 }, (_, i) => page({ path: `/p${i}`, title: `Page ${i}`, description: 'A description with some words.' }))
    expect(() => buildSearchIndex(many)).toThrow(SearchIndexTooBig)
    expect(JSON.stringify(buildSearchIndex([page()])).length).toBeLessThan(SEARCH_INDEX_MAX_BYTES)
  })

  it('picks /search when that page has the section', () => {
    const search = [{ id: 'b_s', type: 'Search', v: 1, props: { heading: 'Search' } }]
    expect(pageHasSearch(search)).toBe(true)
    expect(searchTargetPath([{ path: '/about', blocks: search }, { path: '/search', blocks: search }])).toBe('/search')
    expect(searchTargetPath([{ path: '/zebra', blocks: search }, { path: '/about', blocks: search }])).toBe('/about')
    expect(searchTargetPath([{ path: '/about', blocks: [story] }])).toBeNull()
  })

  it('embeds the same ranker the server runs, inside the gzip budget', () => {
    expect(SEARCH_JS).toContain(tokenize.toString().replace(/__name\([^)]*\);/g, ''))
    expect(SEARCH_JS).toContain(rankSearch.toString().replace(/__name\([^)]*\);/g, ''))
    expect(SEARCH_JS).not.toContain('__name')
    expect(gzipSync(SEARCH_JS).length).toBeLessThanOrEqual(SEARCH_JS_GZIP_MAX_BYTES)
  })
})
