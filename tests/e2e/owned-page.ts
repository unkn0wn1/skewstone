// Each e2e spec shares one seeded server. A page is addressed by id and a unique title, never by a
// seeded title: Playwright's default name match is a substring, so "Winter appeal review" used to
// satisfy a locator for "Winter appeal".
import { expect, type Page, type TestInfo } from 'playwright/test'
import { Hero } from '../../shared/blocks/library'

/** Page titles `scripts/seed.ts` creates on the e2e server (`SEED_SAMPLE_PAGES=1`). */
export const SEEDED_PAGE_TITLES = ['Home', 'Winter appeal'] as const

export interface OwnedBlock {
  type: string
  props: Record<string, unknown>
}

export interface OwnedPage {
  id: string
  title: string
  slug: string
}

export interface OwnedPageOptions {
  /** Short label, shown in the title. Must not contain a seeded page title. */
  label?: string
  template?: string
  /** Open on the sample hero, so the outline has a Hero to select. */
  hero?: boolean
  blocks?: OwnedBlock[]
}

export function quoteBlock(text: string): OwnedBlock {
  return { type: 'Quote', props: { text, attribution: 'A volunteer' } }
}

function stamp(info: TestInfo): string {
  // Digits only, so the title cannot contain "Home" or "Winter appeal" by chance.
  return `${Date.now()}-${info.workerIndex}-${info.repeatEachIndex}`
}

export function ownedTitle(info: TestInfo, label: string): { title: string; slug: string } {
  const id = stamp(info)
  const title = `${label} ${id}`.slice(0, 120)
  const slug = `p-${id}`.slice(0, 80)
  for (const seed of SEEDED_PAGE_TITLES) {
    if (title.toLowerCase().includes(seed.toLowerCase())) {
      throw new Error(`Fixture title "${title}" contains the seeded title "${seed}".`)
    }
  }
  return { title, slug }
}

export async function builderApi(page: Page, method: string, path: string, data?: unknown): Promise<Record<string, any>> {
  const origin = new URL(page.url()).origin
  const res = await page.request.fetch(path, {
    method,
    headers: { Origin: origin, Accept: 'application/json', 'Content-Type': 'application/json' },
    data,
  })
  const text = await res.text()
  expect(res.ok(), `${method} ${path} ${res.status()}: ${text.slice(0, 500)}`).toBeTruthy()
  return text ? JSON.parse(text) as Record<string, any> : {}
}

export async function createOwnedPage(page: Page, info: TestInfo, opts: OwnedPageOptions = {}): Promise<OwnedPage> {
  const { title, slug } = ownedTitle(info, opts.label ?? 'Page')
  const blocks: OwnedBlock[] = []
  if (opts.hero) blocks.push({ type: 'Hero', props: { ...Hero.sample } as Record<string, unknown> })
  if (opts.blocks) blocks.push(...opts.blocks)
  const created = await builderApi(page, 'POST', '/api/v1/pages', { title, template: opts.template ?? 'standard', slug })
  const id = String(created.page?.id ?? '')
  expect(id, 'created page id').toBeTruthy()
  if (blocks.length) {
    const revision = Number(created.revision ?? created.page?.draftRevision ?? 0)
    await builderApi(page, 'POST', '/api/v1/gui/pages/ops', { page_id: id,
      base_revision: revision, reason: 'Autosaved in the page editor',
      ops: blocks.map((block) => ({ op: 'add_block', block })),
    })
  }
  return { id, title, slug }
}

/** The card's accessible name includes its status, path and time. The heading is the title alone. */
export function cardByTitle(page: Page, title: string) {
  return page.getByRole('link').filter({
    has: page.getByRole('heading', { level: 2, name: title, exact: true }),
  })
}

export function headingByTitle(page: Page, title: string, level = 1) {
  return page.getByRole('heading', { level, name: title, exact: true })
}

export async function openOwnedEditor(page: Page, info: TestInfo, opts: OwnedPageOptions = {}): Promise<OwnedPage> {
  const owned = await createOwnedPage(page, info, opts)
  await page.goto(`/pages/${owned.id}`)
  await expect(headingByTitle(page, owned.title)).toBeVisible({ timeout: 20_000 })
  return owned
}
