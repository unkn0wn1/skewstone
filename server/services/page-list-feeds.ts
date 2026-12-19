// One RSS file per folder that has a published child. Written on every release; stale feeds are removed.
import { mkdirSync, readdirSync, renameSync, lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { PAGE_LIST_FEED_MAX } from '../../shared/budgets'
import { folderFeedHrefs, pageListPropsSchema, selectPageList, type PageListEntry } from '../../shared/page-lists'
import { publicUrl, type SiteRenderContext } from './render'

export function writeFolderFeeds(dest: string, paths: readonly string[], loadCatalog: () => PageListEntry[], site: SiteRenderContext, now: Date): void {
  const hrefs = folderFeedHrefs(paths)
  const catalog = hrefs.length ? loadCatalog() : []
  const clock = { instant: now, timeZone: site.timeZone || 'UTC' }
  const written = new Set<string>()
  for (const href of hrefs) {
    const folder = href === '/feed.xml' ? '/' : href.slice(0, -'/feed.xml'.length)
    const props = pageListPropsSchema.parse({ source: { kind: 'folder', path: folder }, sort: 'newest', limit: PAGE_LIST_FEED_MAX })
    const items = selectPageList(props, catalog, '', clock, { dropNoindex: true })
    const file = href.replace(/^\//, '')
    replaceFile(join(dest, file), feedXml(site, folder, catalog, items, clock.instant))
    written.add(file)
  }
  for (const file of feedFiles(dest)) {
    if (!written.has(file)) unlinkSync(join(dest, file))
  }
}

function feedXml(site: SiteRenderContext, folder: string, catalog: readonly PageListEntry[], items: readonly PageListEntry[], now: Date): string {
  const page = catalog.find((entry) => entry.path === folder)
  const title = folder === '/' ? site.name : (page?.title || folder)
  const link = publicUrl(site.origin, folder)
  const rows = items.map((item) => itemXml(site, item)).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
<title>${xml(title)}</title>
<link>${xml(link)}</link>
<description>${xml(title)}</description>
<lastBuildDate>${now.toUTCString()}</lastBuildDate>
${rows}</channel>
</rss>
`
}

function itemXml(site: SiteRenderContext, item: PageListEntry): string {
  const description = item.description?.trim()
  const when = item.date ? rssDate(item.date) : ''
  return `<item>
<title>${xml(item.title)}</title>
<link>${xml(publicUrl(site.origin, item.path))}</link>
${description ? `<description>${xml(description)}</description>\n` : ''}${when ? `<pubDate>${when}</pubDate>\n` : ''}</item>
`
}

function rssDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return ''
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).toUTCString()
}

function xml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function replaceFile(filePath: string, content: string): void {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, `.${basename(filePath)}.${process.pid}.tmp`)
  try {
    writeFileSync(tmp, content)
    renameSync(tmp, filePath)
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {
      // The temp file was not created, or rename already took it.
    }
    throw error
  }
}

function feedFiles(dir: string, prefix = ''): string[] {
  const found: string[] = []
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return found
  }
  for (const name of names) {
    const abs = join(dir, name)
    let info: ReturnType<typeof lstatSync>
    try {
      info = lstatSync(abs)
    } catch {
      continue
    }
    if (info.isSymbolicLink()) continue
    if (info.isDirectory()) found.push(...feedFiles(abs, `${prefix}${name}/`))
    else if (name === 'feed.xml') found.push(`${prefix}feed.xml`)
  }
  return found
}
