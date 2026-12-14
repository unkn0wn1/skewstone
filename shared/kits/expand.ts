// Turn a kit's news posts into the pages and cards a site stores.
// Dates are counted back from the build date, the same way the Lumenvale seed did.
import type { SiteKit } from './schema'
import { textDoc } from './text'

const DAY = 24 * 3600_000

export function kitLongDate(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export interface KitSection {
  type: string
  props: Record<string, unknown>
}

export interface KitPage {
  key: string
  path: string
  title: string
  pageType: string
  parent?: string
  seo: { description: string }
  sections: KitSection[]
}

interface DatedPost {
  key: string
  title: string
  summary: string
  body: string[]
  image: string
  dateLabel: string
}

function altFor(kit: SiteKit, ref: string): string {
  const key = ref.startsWith('@') ? ref.slice(1) : ref
  const media = kit.content.media.find((entry) => entry.key === key)
  if (!media) throw new Error(`There is no picture called ${ref}.`)
  return media.alt
}

function imageRef(kit: SiteKit, ref: string): { media: string; alt: string } {
  return { media: ref, alt: altFor(kit, ref) }
}

function isNewsCards(value: unknown): value is { source: 'news'; limit?: number } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return (value as { source?: unknown }).source === 'news'
}

/** Pages in the order they are created, with news articles inserted after their parent. */
export function expandKitPages(kit: SiteKit, built: Date): KitPage[] {
  const news = kit.content.news
  const posts: DatedPost[] = (news?.posts ?? []).map((post) => ({
    key: post.key,
    title: post.title,
    summary: post.summary,
    body: post.body,
    image: post.image,
    dateLabel: kitLongDate(new Date(built.getTime() - post.daysAgo * DAY)),
  }))
  const parent = news ? kit.content.pages.find((entry) => entry.key === news.article.parent) : undefined
  const cardsFor = (limit: number | undefined) => {
    const slice = limit === undefined ? posts : posts.slice(0, limit)
    return slice.map((post) => ({
      title: post.title,
      text: `${post.dateLabel}. ${post.summary}`,
      image: imageRef(kit, post.image),
      link: { label: news!.cardLinkLabel, href: `${parent!.path.replace(/\/$/, '')}/${post.key}` },
    }))
  }
  const expandSections = (sections: KitSection[]): KitSection[] =>
    sections.map((section) => {
      const cards = section.props.cards
      if (!isNewsCards(cards)) return section
      return { type: section.type, props: { ...section.props, cards: cardsFor(cards.limit) } }
    })

  const pages: KitPage[] = []
  for (const page of kit.content.pages) {
    pages.push({ ...page, sections: expandSections(page.sections) })
    if (!news || !parent || page.key !== news.article.parent) continue
    for (const post of posts) {
      pages.push({
        key: post.key,
        path: `${parent.path.replace(/\/$/, '')}/${post.key}`,
        title: post.title,
        pageType: news.article.pageType,
        parent: news.article.parent,
        seo: { description: post.summary },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: post.title,
              subheading: `${post.dateLabel}. ${post.summary}`,
              image: imageRef(kit, post.image),
              tone: 'primary',
              mode: 'image',
              size: 'short',
            },
          },
          { type: 'RichText', props: { content: textDoc([`Published ${post.dateLabel}.`, ...post.body]) } },
          {
            type: 'CallToAction',
            props: {
              heading: news.article.closing.heading,
              button: { label: news.article.closing.label, href: news.article.closing.href },
              tone: news.article.closing.tone,
            },
          },
        ],
      })
    }
  }
  return pages
}
