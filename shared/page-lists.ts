// Which published pages a Page list shows, and the props of that block.
// Pure: no database and no clock. The caller passes the catalog and the moment.
import { z } from 'zod'
import { PAGE_LIST_CARD_MAX, PAGE_LIST_DEFAULT_LIMIT, PAGE_LIST_PIN_MAX } from './budgets'
import { linkRef, sectionBackground, text } from './blocks/define'
import { listingDateSchema, listingTagSchema } from './page'

const sitePath = z.string().trim().regex(/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/, { message: 'Use a path like /news.' })
const pageTypeKey = z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'Use a page type key like news.' })
const pageId = z.string().trim().min(1).max(80)

const folderSource = z.object({ kind: z.literal('folder'), path: sitePath }).strict()
const typeSource = z.object({ kind: z.literal('type'), pageType: pageTypeKey }).strict()
const pagesSource = z.object({ kind: z.literal('pages'), pageIds: z.array(pageId).min(1).max(PAGE_LIST_CARD_MAX) }).strict()

export const pageListSourceSchema = z.discriminatedUnion('kind', [folderSource, typeSource, pagesSource])

export const pageListPropsSchema = z
  .object({
    heading: text({ max: 80 }),
    source: pageListSourceSchema,
    sort: z.enum(['newest', 'oldest', 'title', 'manual']),
    limit: z.number().int().min(1).max(PAGE_LIST_CARD_MAX).default(PAGE_LIST_DEFAULT_LIMIT),
    tag: listingTagSchema.optional(),
    pins: z
      .array(
        z
          .object({
            pageId,
            until: listingDateSchema.optional(),
          })
          .strict(),
      )
      .max(PAGE_LIST_PIN_MAX)
      .optional(),
    upcoming: z.boolean().default(false),
    seeAll: linkRef.optional(),
    layout: z.enum(['cards', 'plain', 'overlay', 'rows']).default('cards'),
    columns: z.enum(['2', '3', '4']).optional(),
    background: sectionBackground,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.source.kind === 'pages' && value.sort !== 'manual') {
      ctx.addIssue({ code: 'custom', path: ['sort'], message: 'A list of chosen pages uses manual order.' })
    }
    if (value.source.kind !== 'pages' && value.sort === 'manual') {
      ctx.addIssue({ code: 'custom', path: ['sort'], message: 'Manual order is only for chosen pages.' })
    }
    if (value.tag && value.source.kind === 'pages') {
      ctx.addIssue({ code: 'custom', path: ['tag'], message: 'A tag filter is for a folder or a page type.' })
    }
  })

export type PageListProps = z.infer<typeof pageListPropsSchema>

/** One published page the list may show. Built from the manifest version, not the pages row. */
export interface PageListEntry {
  id: string
  path: string
  pageType: string
  title: string
  description: string | null
  imageId: string | null
  date: string | null
  tags: string[]
  hideFromLists: boolean
  noindex: boolean
}

export interface PageListCard {
  id: string
  title: string
  text: string
  imageId: string | null
  /** The date in words, or empty when the page has no date. */
  label: string
  href: string
}

export interface PageListClock {
  instant: Date
  timeZone: string
}

function dayKey(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant)
}

function dateLabel(date: string, timeZone: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const instant = new Date(Date.UTC(year!, (month ?? 1) - 1, day ?? 1))
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(instant)
}

function inFolder(entry: PageListEntry, folder: string): boolean {
  if (folder === '/') return entry.path !== '/'
  if (entry.path === folder) return false
  return entry.path.startsWith(`${folder}/`)
}

function byTitlePath(a: PageListEntry, b: PageListEntry): number {
  const title = a.title.localeCompare(b.title, 'en')
  return title || a.path.localeCompare(b.path, 'en')
}

function bySort(sort: PageListProps['sort']): (a: PageListEntry, b: PageListEntry) => number {
  if (sort === 'title' || sort === 'manual') return byTitlePath
  const newest = sort === 'newest'
  return (a, b) => {
    if (a.date && b.date) {
      const date = newest ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)
      return date || byTitlePath(a, b)
    }
    if (a.date) return -1
    if (b.date) return 1
    return byTitlePath(a, b)
  }
}

function toCard(entry: PageListEntry, timeZone: string): PageListCard {
  return {
    id: entry.id,
    title: entry.title,
    text: entry.description?.trim() ?? '',
    imageId: entry.imageId,
    label: entry.date ? dateLabel(entry.date, timeZone) : '',
    href: entry.path,
  }
}

export interface PageListSelect {
  /** Folder feeds leave out pages that ask not to be indexed. On-site lists do not. */
  dropNoindex?: boolean
}

/** The cards for one block, in order. Pins first. The page being drawn is left out. */
export function queryPageList(
  props: PageListProps,
  catalog: readonly PageListEntry[],
  selfId: string,
  clock: PageListClock,
  opts: PageListSelect = {},
): PageListCard[] {
  return selectPageList(props, catalog, selfId, clock, opts).map((entry) => toCard(entry, clock.timeZone))
}

/** The same selection as {@link queryPageList}, before the cards are drawn. */
export function selectPageList(
  props: PageListProps,
  catalog: readonly PageListEntry[],
  selfId: string,
  clock: PageListClock,
  opts: PageListSelect = {},
): PageListEntry[] {
  const today = dayKey(clock.instant, clock.timeZone)
  const byId = new Map(catalog.map((entry) => [entry.id, entry]))
  let members = catalog.filter((entry) => {
    if (entry.id === selfId) return false
    if (opts.dropNoindex && entry.noindex) return false
    if (props.source.kind === 'folder') {
      if (entry.hideFromLists || !inFolder(entry, props.source.path)) return false
      if (props.tag && !entry.tags.includes(props.tag)) return false
      return true
    }
    if (props.source.kind === 'type') {
      if (entry.hideFromLists || entry.pageType !== props.source.pageType) return false
      if (props.tag && !entry.tags.includes(props.tag)) return false
      return true
    }
    return props.source.pageIds.includes(entry.id)
  })
  if (props.upcoming) members = members.filter((entry) => !!entry.date && entry.date >= today)
  if (props.layout === 'overlay') members = members.filter((entry) => !!entry.imageId)

  const pinned: PageListEntry[] = []
  const seen = new Set<string>()
  for (const pin of props.pins ?? []) {
    if (pin.until && pin.until < today) continue
    const entry = byId.get(pin.pageId)
    if (!entry || !members.includes(entry) || seen.has(entry.id)) continue
    seen.add(entry.id)
    pinned.push(entry)
  }
  const rest = members.filter((entry) => !seen.has(entry.id))
  const ordered = props.source.kind === 'pages'
    ? props.source.pageIds.flatMap((id) => {
        const entry = rest.find((item) => item.id === id)
        return entry ? [entry] : []
      })
    : [...rest].sort(bySort(props.sort))
  return [...pinned, ...ordered].slice(0, props.limit)
}

/** `/feed.xml` when any page other than home is published, and one feed per folder page that has a child. */
export function folderFeedHrefs(paths: readonly string[]): string[] {
  const hrefs: string[] = []
  if (paths.some((path) => path !== '/')) hrefs.push('/feed.xml')
  for (const path of paths) {
    if (path === '/') continue
    if (paths.some((other) => other.startsWith(`${path}/`))) hrefs.push(`${path}/feed.xml`)
  }
  return hrefs
}
