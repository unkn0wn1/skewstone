// Visitor search. tokenize and rankSearch are embedded into search.js by source, so they
// must not mention an import, a module binding, or anything defined outside the function.
import { textLeaves } from './agent/content'
import { SEARCH_INDEX_MAX_BYTES, SEARCH_PAGE_TEXT_MAX_BYTES } from './budgets'

/** Lower-case words of two or more letters or digits. No stemming. */
export function tokenize(query: string): string[] {
  const found = query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)
  const words = found === null ? [] : found
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (word !== undefined && word.length >= 2) out.push(word)
  }
  return out
}

export interface SearchHit {
  path: string
  title: string
  snippet: string
}

/** A short extract around the first matching word. Embedded next to rankSearch. */
export function searchSnippet(page: { title: string; description: string; text: string }, token: string): string {
  const blob = page.text || page.description || ''
  const lower = blob.toLowerCase()
  const at = lower.indexOf(token)
  if (at < 0) return (page.description || blob).slice(0, 160)
  const start = at > 40 ? at - 40 : 0
  const end = at + token.length + 80 < blob.length ? at + token.length + 80 : blob.length
  let slice = ''
  for (let i = start; i < end; i++) {
    const ch = blob.charAt(i)
    slice += ch === '\n' || ch === '\t' ? ' ' : ch
  }
  while (slice.indexOf('  ') >= 0) slice = slice.replace('  ', ' ')
  slice = slice.trim()
  return (start > 0 ? '…' : '') + slice + (end < blob.length ? '…' : '')
}

/** Title weighs 5, the description 3, the body 1, and a whole phrase 2 more. Embedded next to rankSearch. */
export function searchScore(title: string, description: string, text: string, tokens: string[], phrase: string): number {
  let score = 0
  for (let t = 0; t < tokens.length; t++) {
    const token = tokens[t]
    if (token === undefined) continue
    if (title.indexOf(token) >= 0) score += 5
    if (description.indexOf(token) >= 0) score += 3
    if (text.indexOf(token) >= 0) score += 1
  }
  if (phrase.length >= 2 && (title.indexOf(phrase) >= 0 || description.indexOf(phrase) >= 0 || text.indexOf(phrase) >= 0)) score += 2
  return score
}

/**
 * Rank pages for a query. Title matches weigh more than the description, which weighs more than the body.
 * At most 20 hits. An empty query or an index this build does not know returns nothing.
 * Calls tokenize, searchScore and searchSnippet by name. Those are embedded beside it.
 */
export function rankSearch(index: { v: number; pages: { path: string; title: string; description: string; text: string }[] }, query: string): SearchHit[] {
  if (!index || index.v !== 1 || !Array.isArray(index.pages)) return []
  const tokens = tokenize(query)
  if (!tokens.length) return []
  const phrase = query.trim().toLowerCase()
  const first = tokens[0]
  if (first === undefined) return []
  const scored: { path: string; title: string; snippet: string; score: number }[] = []
  for (let i = 0; i < index.pages.length; i++) {
    const page = index.pages[i]
    if (!page) continue
    const title = (page.title || '').toLowerCase()
    const description = (page.description || '').toLowerCase()
    const text = (page.text || '').toLowerCase()
    const score = searchScore(title, description, text, tokens, phrase)
    if (score <= 0) continue
    scored.push({ path: page.path, title: page.title || page.path, snippet: searchSnippet(page, first), score })
  }
  scored.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score
    if (a.path < b.path) return -1
    if (a.path > b.path) return 1
    return 0
  })
  const hits: SearchHit[] = []
  for (let i = 0; i < scored.length && i < 20; i++) {
    const row = scored[i]
    if (!row) continue
    hits.push({ path: row.path, title: row.title, snippet: row.snippet })
  }
  return hits
}

export class SearchIndexTooBig extends Error {
  readonly bytes: number
  readonly pages: number
  constructor(bytes: number, pages: number) {
    super(`The search index is ${bytes} bytes, over the limit, from ${pages} pages. Hide pages from site search, or the publish cannot finish.`)
    this.name = 'SearchIndexTooBig'
    this.bytes = bytes
    this.pages = pages
  }
}

export interface SearchIndexPage {
  path: string
  locale: string
  title: string
  description: string
  text: string
}

export interface SearchIndex {
  v: 1
  pages: SearchIndexPage[]
}

export interface SearchSourcePage {
  path: string
  locale: string
  title: string
  description: string
  /** Search-engine title, copied into the body when it differs from the page title. */
  seoTitle?: string | null
  blocks: unknown
  noindex: boolean
  hideFromSearch: boolean
  isSystem: boolean
}

function isSearchBlock(value: unknown): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && (value as { type?: unknown }).type === 'Search'
}

/** Drop Search sections so the placeholder is not a hit for the word "search". */
function withoutSearch(value: unknown): unknown {
  if (Array.isArray(value)) {
    const next: unknown[] = []
    for (const item of value) {
      if (isSearchBlock(item)) continue
      next.push(withoutSearch(item))
    }
    return next
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) out[key] = withoutSearch(child)
    return out
  }
  return value
}

function capUtf8(text: string, max: number): string {
  const buf = Buffer.from(text, 'utf8')
  if (buf.length <= max) return text
  let end = max
  while (end > 0) {
    const byte = buf[end]
    if (byte === undefined || (byte & 0xc0) !== 0x80) break
    end--
  }
  return buf.subarray(0, end).toString('utf8')
}

function altText(value: unknown, media: Record<string, { alt: string | null; decorative: boolean }>, out: string[]) {
  if (Array.isArray(value)) {
    for (const item of value) altText(item, media, out)
    return
  }
  if (!value || typeof value !== 'object') return
  const rec = value as Record<string, unknown>
  if (typeof rec.media === 'string' && rec.type === undefined) {
    const entry = media[rec.media]
    if (entry && !entry.decorative) {
      const own = typeof rec.alt === 'string' ? rec.alt.trim() : ''
      const alt = own || (entry.alt ?? '').trim()
      if (alt) out.push(alt)
    }
  }
  for (const child of Object.values(rec)) altText(child, media, out)
}

export function pageHasSearch(blocks: unknown): boolean {
  if (Array.isArray(blocks)) return blocks.some((item) => pageHasSearch(item))
  if (!blocks || typeof blocks !== 'object') return false
  if (isSearchBlock(blocks)) return true
  return Object.values(blocks as Record<string, unknown>).some((child) => pageHasSearch(child))
}

/** `/search` wins when that page has the section. Otherwise the first path. */
export function searchTargetPath(pages: { path: string; blocks: unknown }[]): string | null {
  const hits: string[] = []
  for (const page of pages) {
    if (pageHasSearch(page.blocks)) hits.push(page.path)
  }
  if (!hits.length) return null
  const preferred = hits.find((path) => path === '/search' || path === '/search/')
  if (preferred) return preferred
  hits.sort((a, b) => a.localeCompare(b))
  return hits[0] ?? null
}

export function buildSearchIndex(pages: SearchSourcePage[], media: Record<string, { alt: string | null; decorative: boolean }> = {}): SearchIndex {
  const records: SearchIndexPage[] = []
  for (const page of pages) {
    if (page.isSystem || page.noindex || page.hideFromSearch) continue
    const kept = withoutSearch(page.blocks)
    const parts: string[] = []
    const seoTitle = page.seoTitle?.trim() ?? ''
    if (seoTitle && seoTitle !== page.title.trim()) parts.push(seoTitle)
    for (const leaf of textLeaves(kept)) {
      const text = leaf.text.trim()
      if (text) parts.push(text)
    }
    altText(kept, media, parts)
    records.push({
      path: page.path,
      locale: page.locale || 'en',
      title: page.title,
      description: page.description,
      text: capUtf8(parts.join('\n'), SEARCH_PAGE_TEXT_MAX_BYTES),
    })
  }
  records.sort((a, b) => a.path.localeCompare(b.path))
  const index: SearchIndex = { v: 1, pages: records }
  const bytes = Buffer.byteLength(JSON.stringify(index), 'utf8')
  if (bytes > SEARCH_INDEX_MAX_BYTES) throw new SearchIndexTooBig(bytes, records.length)
  return index
}
