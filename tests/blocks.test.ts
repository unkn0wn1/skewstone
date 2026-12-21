import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { defineBlock, text } from '../shared/blocks/define'
import { createDefaultRegistry, createRegistry } from '../shared/blocks/registry'
import { CORE_BLOCKS, Divider, Hero, SAMPLE_MEDIA_ID, SAMPLE_VIDEO_ID, Spacer, STARTER_BLOCKS, VideoHero } from '../shared/blocks/library'
import { SECTION_CASES } from './fixtures/sections-default/cases'
import { describeProps } from '../shared/blocks/fields'
import { STARTER_TEMPLATES } from '../server/services/seed-data'
import { getTemplateRules } from '../server/services/templates'
import { checkTemplateRules, withLibraryBlockUpdates } from '../shared/templates'
import { setup } from './helpers'
import { migratePageDoc, PageMigrationError } from '../shared/page'

describe('block registry', () => {
  const registry = createDefaultRegistry()

  it('every core block validates its own sample and produces JSON Schema', () => {
    for (const def of CORE_BLOCKS) {
      const res = registry.validate({ id: 'b_test1', type: def.type, v: def.version, props: def.sample as Record<string, unknown> })
      expect(res.ok, def.type).toBe(true)
      expect(registry.jsonSchema(def.type)).toHaveProperty('type', 'object')
    }
  })

  it('derives the starter and core lists from each block tier', () => {
    expect(CORE_BLOCKS.length).toBeGreaterThan(0)
    expect(new Set(CORE_BLOCKS.map((block) => block.type)).size).toBe(CORE_BLOCKS.length)
    for (const block of CORE_BLOCKS) expect(block.tier, block.type).toMatch(/^(starter|core)$/)
    expect(STARTER_BLOCKS.map((block) => block.type)).toEqual(CORE_BLOCKS.filter((block) => block.tier === 'starter').map((block) => block.type))
    const all = SECTION_CASES.find((entry) => entry.name === 'all-blocks-default')!
    expect(all.doc.blocks.map((block) => block.type)).toEqual(STARTER_BLOCKS.map((block) => block.type))
    const onPage = new Set(all.doc.blocks.map((block) => block.type))
    for (const block of CORE_BLOCKS) {
      if (block.tier === 'core') expect(onPage.has(block.type), block.type).toBe(false)
    }
  })

  it('gives plain-English issues with paths', () => {
    const res = registry.validate({ id: 'b_test1', type: 'Hero', v: 1, props: { heading: 'x'.repeat(81), image: { media: 'nope' } } }, 'blocks.0.props')
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.issues.map((i) => i.path)).toContain('blocks.0.props.heading')
      expect(res.issues.find((i) => i.path === 'blocks.0.props.heading')?.message).toMatch(/under 80/)
    }
  })

  it('migrates old blocks forward on read', () => {
    const v1 = { type: 'Banner', version: 1, label: 'Banner', category: 'Text' as const, props: z.object({ title: text({ max: 50, required: true }) }), sample: { title: 'x' } }
    const v2 = defineBlock({
      ...v1,
      version: 2,
      props: z.object({ heading: text({ max: 50, required: true }), tone: z.enum(['a', 'b']) }),
      migrations: { 1: ({ title, ...rest }) => ({ ...rest, heading: title, tone: 'a' }) },
      sample: { heading: 'x', tone: 'a' },
    })
    const reg = createRegistry([v2])
    const migrated = reg.migrate({ id: 'b_abcd', type: 'Banner', v: 1, props: { title: 'Old' } })
    expect(migrated).toEqual({ id: 'b_abcd', type: 'Banner', v: 2, props: { heading: 'Old', tone: 'a' } })
    expect(reg.validate(migrated).ok).toBe(true)

    const doc = migratePageDoc({ schemaVersion: 1, title: 'T', seo: {}, blocks: [{ id: 'b_abcd', type: 'Banner', v: 1, props: { title: 'Old' } }] }, reg)
    expect(doc.blocks[0]!.v).toBe(2)
  })

  it('refuses blocks from a newer version and documents from the future', () => {
    expect(() => registry.migrate({ id: 'b_abcd', type: 'Hero', v: 99, props: {} })).toThrow(/newer/)
    expect(() => migratePageDoc({ schemaVersion: 99, title: 'T', seo: {}, blocks: [] }, registry)).toThrow(PageMigrationError)
  })

  it('a block without a migration path cannot be defined', () => {
    expect(() => defineBlock({ type: 'X', version: 2, label: 'X', category: 'Text', props: z.object({}), sample: {} })).toThrow(/no migration/)
  })

  it('accepts an old hero and the four modes, and rejects a broken carousel', () => {
    const image = { media: SAMPLE_MEDIA_ID, alt: 'A rescued puppy wrapped in a blanket' }
    const base = { heading: 'Keep them warm', image }
    const block = (props: Record<string, unknown>) => ({ id: 'b_test1', type: 'Hero', v: 1, props })
    expect(registry.validate(block(Hero.sample as Record<string, unknown>)).ok).toBe(true)
    expect(registry.validate(block(base)).ok).toBe(true)
    expect(registry.validate(block({ ...base, mode: 'image' })).ok).toBe(true)
    expect(registry.validate(block({ ...base, mode: 'video', video: SAMPLE_VIDEO_ID })).ok).toBe(true)
    expect(registry.validate(block({ ...base, mode: 'image-carousel', slides: [{ image }, { image }] })).ok).toBe(true)
    expect(registry.validate(block({ ...base, mode: 'video-carousel', slides: [{ video: SAMPLE_VIDEO_ID }, { video: SAMPLE_VIDEO_ID }] })).ok).toBe(true)

    const noVideo = registry.validate(block({ ...base, mode: 'video' }))
    expect(noVideo.ok).toBe(false)
    if (!noVideo.ok) expect(noVideo.issues.some((issue) => issue.path.endsWith('video'))).toBe(true)

    const oneSlide = registry.validate(block({ ...base, mode: 'video-carousel', slides: [{ video: SAMPLE_VIDEO_ID }] }))
    expect(oneSlide.ok).toBe(false)
    if (!oneSlide.ok) expect(oneSlide.issues.some((issue) => issue.path.endsWith('slides'))).toBe(true)

    const noImage = registry.validate(block({ ...base, mode: 'image-carousel', slides: [{ image }, { heading: 'Second' }] }))
    expect(noImage.ok).toBe(false)
    if (!noImage.ok) expect(noImage.issues.some((issue) => issue.path.endsWith('image'))).toBe(true)
  })

  it('treats a VideoHero as satisfying a required Hero on a Home page', () => {
    const rules = { schemaVersion: 1 as const, label: 'Home', allowedBlocks: ['Hero', 'VideoHero', 'RichText'], requiredBlocks: ['Hero'], startingBlocks: [] }
    const placed = (type: string) => [{ path: 'blocks.0', block: { type } }]
    expect(checkTemplateRules(placed('VideoHero'), rules, { enforceRequired: true })).toEqual([])
    expect(checkTemplateRules(placed('RichText'), rules, { enforceRequired: true })[0]?.message).toMatch(/needs a "Hero"/)
    expect(VideoHero.sample.video).toBeTruthy()
  })

  it('guides the four Hero layouts and keeps several clips on Hero', () => {
    expect(Hero.ai?.fields).toMatch(/single photo, single video, photo carousel, or video carousel/)
    expect(Hero.ai?.fields).toMatch(/real photo/)
    expect(Hero.ai?.fields).toMatch(/video from the library/)
    expect(Hero.ai?.fields).toContain('Do not stack a Hero and a VideoHero')
    expect(Hero.ai?.fields).toMatch(/layout is cover, split or text/)
    expect(Hero.ai?.fields).toMatch(/omit the photo only then/)
    expect(Hero.ai?.avoidWhen).toMatch(/same layout/)
    expect(VideoHero.ai?.fields).toContain('This is the single clip')
    expect(VideoHero.ai?.fields).toContain('Several clips belong on Hero')
    expect(Hero.ai?.good.props).not.toHaveProperty('mode')
  })
})

describe('template library updates', () => {
  it('adds the new campaign blocks to older broad and story templates', () => {
    const broad = withLibraryBlockUpdates({
      schemaVersion: 1,
      label: 'Standard',
      allowedBlocks: ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'Stats', 'CardGrid', 'CallToAction', 'FAQ', 'DonationEmbed', 'Embed'],
      requiredBlocks: [],
      startingBlocks: [],
    })
    expect(broad.allowedBlocks).toEqual(expect.arrayContaining(['ImpactTiers', 'DonationProgress', 'MatchBanner', 'MatchThermometer', 'StoryBeforeAfter', 'TrustStrip', 'StripeDonation', 'LogoCloud', 'ContactDetails', 'Team', 'Testimonials', 'Timeline', 'Pricing', 'Search']))
    const story = withLibraryBlockUpdates({
      schemaVersion: 1,
      label: 'Story',
      allowedBlocks: ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'CallToAction', 'DonationEmbed'],
      requiredBlocks: ['RichText'],
      startingBlocks: [],
    })
    expect(story.allowedBlocks).toEqual(expect.arrayContaining(['StoryBeforeAfter', 'TrustStrip', 'Search']))
    expect(story.allowedBlocks).not.toContain('ImpactTiers')
    expect(story.allowedBlocks).not.toContain('MatchThermometer')
    expect(story.allowedBlocks).not.toContain('StripeDonation')
    expect(story.allowedBlocks).not.toContain('LogoCloud')
    expect(story.allowedBlocks).not.toContain('ContactDetails')
    expect(story.allowedBlocks).not.toContain('Team')
    expect(story.allowedBlocks).not.toContain('Testimonials')
    expect(story.allowedBlocks).not.toContain('Timeline')
    expect(story.allowedBlocks).not.toContain('Pricing')
  })

  it('lets a new story page type include an Embed, and leaves an older story list alone', () => {
    expect(STARTER_TEMPLATES.story?.allowedBlocks).toContain('Embed')
    const index = STARTER_TEMPLATES.story!.allowedBlocks.indexOf('Gallery')
    expect(STARTER_TEMPLATES.story!.allowedBlocks[index + 1]).toBe('Embed')
    const w = setup()
    expect(getTemplateRules(w.ctx, 'story')?.allowedBlocks).toContain('Embed')
    const older = withLibraryBlockUpdates({
      schemaVersion: 1,
      label: 'Story',
      allowedBlocks: ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'CallToAction', 'DonationEmbed'],
      requiredBlocks: ['RichText'],
      startingBlocks: [],
    })
    expect(older.allowedBlocks).not.toContain('Embed')
  })
})

describe('divider and spacer', () => {
  const registry = createDefaultRegistry()

  it('accepts the three theme steps, fills medium when space is left out, and rejects a length', () => {
    for (const type of ['Divider', 'Spacer'] as const) {
      const def = type === 'Divider' ? Divider : Spacer
      const sample = registry.validate({ id: 'b_space01', type, v: 1, props: def.sample as Record<string, unknown> })
      expect(sample.ok, type).toBe(true)
      for (const space of ['small', 'medium', 'large']) {
        expect(registry.validate({ id: 'b_space01', type, v: 1, props: { space } }).ok, space).toBe(true)
      }
      const omitted = registry.validate({ id: 'b_space01', type, v: 1, props: {} })
      expect(omitted.ok).toBe(true)
      if (omitted.ok) expect(omitted.props).toEqual({ space: 'medium' })
      expect(registry.validate({ id: 'b_space01', type, v: 1, props: { space: '12px' } }).ok).toBe(false)
      expect(registry.validate({ id: 'b_space01', type, v: 1, props: { space: 24 } }).ok).toBe(false)
      expect(registry.validate({ id: 'b_space01', type, v: 1, props: { space: 'medium', height: '40px' } }).ok).toBe(false)
    }
    const space = describeProps(Divider.props).find((field) => field.name === 'space')
    expect(space).toMatchObject({ kind: 'enum', options: ['small', 'medium', 'large'] })
  })
})
