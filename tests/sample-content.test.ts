// A kit page still carrying starter copy, a sample embed, or a placeholder figure warns on publish.
// The warning does not block. overrideReason is the existing publish-anyway note.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { SAMPLE_FORM_ID } from '../shared/embeds'
import type { FieldIssue } from '../shared/issues'
import { SITE_KITS, type SiteKit } from '../shared/kits'
import { expandKitPages } from '../shared/kits/expand'
import { resolveKitValue } from '../shared/kits/resolve'
import { SAMPLE_CONTENT_MESSAGE, kitPlaceholderProblems, sampleContentFindings, sampleContentHash } from '../shared/kits/sample-content'
import { validatePageDoc, type PageDoc } from '../shared/page'
import { auditEvents, reviews } from '../server/db/schema'
import { invoke } from '../server/services/agent/operations'
import { guiPrincipal } from '../server/services/agent/principal'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { AppError } from '../server/services/errors'
import { createEmbed } from '../server/services/site'
import { applyPageOps, createPage, getPage, requirePage } from '../server/services/pages'
import { callOperation, drain } from './agent-helpers'
import { IMG, setup } from './helpers'

const REASON = 'The owner asked to publish this starter page.'
const OVERRIDE = 'Quality snapshot of starter text. Figures marked TBC are not live totals.'

function sampleOf(warnings: FieldIssue[] | undefined): FieldIssue[] {
  return (warnings ?? []).filter((issue) => issue.message.startsWith(SAMPLE_CONTENT_MESSAGE))
}

function numbered(prefix: 'med' | 'emb', n: number): string {
  return `${prefix}_${String(n).padStart(26, '0')}`
}

function resolvedHashes(kit: SiteKit, registry: ReturnType<typeof createDefaultRegistry>, start: number, when: Date): string[] {
  const media = new Map(kit.content.media.map((entry, index) => [entry.key, numbered('med', start + index)]))
  const embed = new Map((kit.content.embeds ?? []).map((entry, index) => [entry.key, numbered('emb', start + index)]))
  const hashes: string[] = []
  for (const page of expandKitPages(kit, when)) {
    const sections = resolveKitValue(page.sections, media, embed) as { type: string; props: Record<string, unknown> }[]
    for (const section of sections) hashes.push(sampleContentHash(registry, section.type, section.props))
  }
  return hashes
}

function pageDoc(kit: SiteKit, registry: ReturnType<typeof createDefaultRegistry>, pageKey: string, start: number, when: Date): PageDoc {
  const page = expandKitPages(kit, when).find((entry) => entry.key === pageKey)
  if (!page) throw new Error(`No ${pageKey} page`)
  const media = new Map(kit.content.media.map((entry, index) => [entry.key, numbered('med', start + index)]))
  const embed = new Map((kit.content.embeds ?? []).map((entry, index) => [entry.key, numbered('emb', start + index)]))
  const sections = resolveKitValue(page.sections, media, embed) as { type: string; props: Record<string, unknown> }[]
  const draft: PageDoc = {
    schemaVersion: 1,
    title: page.title,
    seo: { title: null, description: page.seo.description, image: null, canonical: null, noindex: false },
    listing: { date: null, tags: [], hideFromLists: false },
    blocks: sections.map((section, index) => {
      const def = registry.get(section.type)
      return { id: `b_${String(index + 1).padStart(8, '0')}`, type: section.type, v: def?.version ?? 1, props: section.props }
    }),
  }
  const valid = validatePageDoc(draft, registry, null)
  if (!valid.ok) return draft
  return valid.doc
}

function why(issue: FieldIssue): string {
  return issue.message.replace(/Section b_[a-z0-9]+\./, 'Section #.')
}

describe('sample content hash', () => {
  it('every kit draws its placeholders from the shared list', () => {
    for (const kit of Object.values(SITE_KITS)) expect(kitPlaceholderProblems(kit), kit.key).toEqual([])
  })

  const registry = createDefaultRegistry()

  it('matches across two sites created from the same kit', () => {
    for (const kit of Object.values(SITE_KITS)) {
      const early = resolvedHashes(kit, registry, 1, new Date('2020-03-01T00:00:00.000Z'))
      const later = resolvedHashes(kit, registry, 80, new Date('2026-11-17T00:00:00.000Z'))
      expect(later, kit.key).toEqual(early)
      const homeA = pageDoc(kit, registry, 'home', 1, new Date('2020-03-01T00:00:00.000Z'))
      const homeB = pageDoc(kit, registry, 'home', 80, new Date('2026-11-17T00:00:00.000Z'))
      expect(sampleContentFindings(homeB, registry).map(why), kit.key).toEqual(sampleContentFindings(homeA, registry).map(why))
    }
  })

  it('changing one section changes only that section', () => {
    const kit = SITE_KITS.haven
    const page = expandKitPages(kit, new Date('2026-06-15T12:00:00.000Z')).find((entry) => entry.key === 'home')!
    const media = new Map(kit.content.media.map((entry, index) => [entry.key, numbered('med', index + 1)]))
    const sections = resolveKitValue(page.sections, media, new Map()) as { type: string; props: Record<string, unknown> }[]
    const original = sections.map((section) => sampleContentHash(registry, section.type, section.props))
    const edited = sections.map((section, index) =>
      sampleContentHash(registry, section.type, index === 0 ? { ...section.props, heading: 'The food bank on Harbour Lane' } : section.props),
    )
    expect(edited[0]).not.toBe(original[0])
    expect(edited.slice(1)).toEqual(original.slice(1))
  })
})

describe('sample content on publish', () => {
  function havenSections(types: string[]) {
    const kit = SITE_KITS.haven
    const page = kit.content.pages.find((entry) => entry.key === 'home')!
    const media = new Map(kit.content.media.map((entry) => [entry.key, IMG.media]))
    const picked = types.map((type) => {
      const section = page.sections.find((entry) => entry.type === type)
      if (!section) throw new Error(`Haven home has no ${type}`)
      return section
    })
    return resolveKitValue(picked, media, new Map()) as { type: string; props: Record<string, unknown> }[]
  }

  function publishGui(s: ReturnType<typeof setup>, pageId: string, overrideReason?: string) {
    return invoke(s.ctx, guiPrincipal(s.admin), 'publish_page', {
      page_id: pageId,
      ...(overrideReason ? { overrideReason } : {}),
    }) as { warnings: FieldIssue[]; reviewId: string }
  }

  it('a fresh kit page publishes with the finding, and editing one section clears that section only', async () => {
    const s = setup()
    const sections = havenSections(['Hero', 'TextAndImage'])
    const { page } = createPage(s.ctx, s.admin, { title: 'Help close to home', template: 'standard' })
    applyPageOps(s.ctx, s.admin, page.id, 0, [
      { op: 'set_seo', description: 'A starter page for a local charity.' },
      ...sections.map((section) => ({ op: 'add_block' as const, block: section })),
    ])
    const before = getPage(s.ctx, page.id)
    const heroId = before.doc.blocks[0]!.id
    const storyId = before.doc.blocks[1]!.id
    expect(sampleOf(before.sampleContent).map((issue) => issue.message)).toEqual([
      `${SAMPLE_CONTENT_MESSAGE} (starter text). Section ${heroId}.`,
      `${SAMPLE_CONTENT_MESSAGE} (starter text). Section ${storyId}.`,
    ])
    expect(before.sampleContent.map((issue) => issue.path)).toEqual(['blocks.0', 'blocks.1'])

    const published = publishGui(s, page.id)
    expect(sampleOf(published.warnings).map((issue) => issue.message)).toEqual(sampleOf(before.sampleContent).map((issue) => issue.message))

    await drain(s)
    const revision = requirePage(s.ctx, page.id).draftRevision
    applyPageOps(s.ctx, s.admin, page.id, revision, [{ op: 'update_props', blockId: heroId, props: { heading: 'The food bank on Harbour Lane' } }])
    const again = publishGui(s, page.id)
    expect(sampleOf(again.warnings).map((issue) => issue.message)).toEqual([`${SAMPLE_CONTENT_MESSAGE} (starter text). Section ${storyId}.`])
    expect(sampleOf(again.warnings).map((issue) => issue.path)).toEqual(['blocks.1'])
  })

  it('replacing the sample embed clears it', async () => {
    const s = setup()
    const sample = createEmbed(s.ctx, s.admin, { provider: 'tally', name: 'Sample form', config: { formId: SAMPLE_FORM_ID } })
    const real = createEmbed(s.ctx, s.admin, { provider: 'tally', name: 'Harbour form', config: { formId: 'harbour-lane-form' } })
    const { page } = createPage(s.ctx, s.admin, { title: 'Where to find us', template: 'standard' })
    applyPageOps(s.ctx, s.admin, page.id, 0, [
      { op: 'set_seo', description: 'How to visit.' },
      { op: 'add_block', block: { type: 'Embed', props: { embed: sample.id, title: 'Where to find us' } } },
    ])
    const blockId = getPage(s.ctx, page.id).doc.blocks[0]!.id
    const published = publishGui(s, page.id)
    expect(sampleOf(published.warnings)).toEqual([{ path: 'blocks.0', message: `${SAMPLE_CONTENT_MESSAGE} (sample embed). Section ${blockId}.` }])

    await drain(s)
    applyPageOps(s.ctx, s.admin, page.id, requirePage(s.ctx, page.id).draftRevision, [{ op: 'update_props', blockId, props: { embed: real.id } }])
    const again = publishGui(s, page.id)
    expect(sampleOf(again.warnings)).toEqual([])
  })

  it('a kit figure of an em dash publishes, and the sample warning still names it', () => {
    const s = setup()
    const [stats] = havenSections(['Stats'])
    const { page } = createPage(s.ctx, s.admin, { title: 'Figures you will add', template: 'standard' })
    applyPageOps(s.ctx, s.admin, page.id, 0, [
      { op: 'set_seo', description: 'Figures still to be confirmed.' },
      { op: 'add_block', block: stats! },
    ])
    const blockId = getPage(s.ctx, page.id).doc.blocks[0]!.id
    const published = publishGui(s, page.id)
    expect(sampleOf(published.warnings)).toEqual([
      { path: 'blocks.0', message: `${SAMPLE_CONTENT_MESSAGE} (starter text, placeholder figure). Section ${blockId}.` },
    ])
  })

  it('overrideReason publishes a page with TBC figures and is recorded as today', () => {
    const s = setup()
    const [stats] = havenSections(['Stats'])
    const items = (stats!.props.items as { value: string }[]).map((item) => ({ ...item, value: 'TBC' }))
    const { page } = createPage(s.ctx, s.admin, { title: 'Figures you will add', template: 'standard' })
    applyPageOps(s.ctx, s.admin, page.id, 0, [
      { op: 'set_seo', description: 'Figures still to be confirmed.' },
      { op: 'add_block', block: { type: stats!.type, props: { ...stats!.props, items } } },
    ])
    const blockId = getPage(s.ctx, page.id).doc.blocks[0]!.id
    let stopped: AppError | undefined
    try {
      publishGui(s, page.id)
    } catch (error) {
      stopped = error as AppError
    }
    expect(stopped?.code).toBe('validation_failed')
    expect(stopped?.message).toMatch(/placeholder|Fix these/)
    expect(stopped?.fields?.some((issue) => issue.message.includes('placeholder'))).toBe(true)
    expect(sampleOf(stopped?.extra?.warnings as FieldIssue[])).toEqual([
      { path: 'blocks.0', message: `${SAMPLE_CONTENT_MESSAGE} (placeholder figure). Section ${blockId}.` },
    ])

    const published = publishGui(s, page.id, OVERRIDE)
    expect(sampleOf(published.warnings).map((issue) => issue.message)).toEqual([
      `${SAMPLE_CONTENT_MESSAGE} (placeholder figure). Section ${blockId}.`,
    ])
    const review = s.ctx.db.select().from(reviews).where(eq(reviews.id, published.reviewId)).get()
    expect(review?.overrideReason).toBe(OVERRIDE)
    const audit = s.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'publish.requested')).all()
    expect(audit.some((event) => event.details?.overrideReason === OVERRIDE)).toBe(true)
  })

  it('a non-kit page has no finding', () => {
    const s = setup()
    const { page } = createPage(s.ctx, s.admin, { title: 'Tuesday at the harbour', template: 'standard' })
    applyPageOps(s.ctx, s.admin, page.id, 0, [
      { op: 'set_seo', description: 'A note from the harbour office.' },
      { op: 'add_block', block: { type: 'Quote', props: { text: 'The harbour was quiet on Tuesday.', attribution: 'A neighbour' } } },
    ])
    const published = publishGui(s, page.id)
    expect(sampleOf(published.warnings)).toEqual([])
    expect(sampleOf(getPage(s.ctx, page.id).sampleContent)).toEqual([])
  })

  it('the builder and an agent token get the same warning', async () => {
    const s = setup()
    const sections = havenSections(['Hero'])
    const make = (title: string) => {
      const { page } = createPage(s.ctx, s.admin, { title, template: 'standard' })
      applyPageOps(s.ctx, s.admin, page.id, 0, [
        { op: 'set_seo', description: 'A starter page for a local charity.' },
        { op: 'add_block', block: sections[0]! },
      ])
      return page.id
    }
    const guiId = make('Help close to home')
    const agentId = make('Help close to home again')
    const gui = publishGui(s, guiId)
    const made = createAgentToken(s.ctx, s.admin, { name: 'Kit checker', access: 'draft' })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    const viaAgent = callOperation(s.ctx, agent, 'publish_page', { page_id: agentId, reason: REASON }) as { warnings: FieldIssue[] }
    const checks = callOperation(s.ctx, agent, 'run_checks', { page_id: agentId }) as { warnings: FieldIssue[] }
    const shape = (warnings: FieldIssue[]) => sampleOf(warnings).map((issue) => ({ path: issue.path, why: why(issue) }))
    expect(shape(viaAgent.warnings)).toEqual(shape(gui.warnings))
    expect(shape(checks.warnings)).toEqual(shape(gui.warnings))
  })
})
