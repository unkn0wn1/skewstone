// Templates (page types) are rules, not fixed layouts. See docs/03-block-model.md#templates-page-types.
import { z } from 'zod'
import type { FieldIssue } from './issues'

export const templateRulesSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    label: z.string().trim().min(1).max(60),
    allowedBlocks: z.array(z.string()).min(1),
    requiredBlocks: z.array(z.string()).default([]),
    startingBlocks: z.array(z.object({ type: z.string(), props: z.record(z.string(), z.unknown()) })).default([]),
  })
  .strict()

export type TemplateRules = z.infer<typeof templateRulesSchema>

/** A section at the top of the page or inside a column. `path` is the block, so a type error is `${path}.type`. */
export interface PlacedSection {
  path: string
  block: { type: string }
}

/** Allowed blocks are always checked, including inside a column. Required blocks only at submission, so half-built drafts can be saved. */
export function checkTemplateRules(sections: readonly PlacedSection[], rules: TemplateRules, opts: { enforceRequired: boolean }): FieldIssue[] {
  const issues: FieldIssue[] = []
  for (const section of sections) {
    if (!rules.allowedBlocks.includes(section.block.type)) {
      issues.push({ path: `${section.path}.type`, message: `A "${section.block.type}" section isn't allowed on a ${rules.label} page.` })
    }
  }
  if (opts.enforceRequired) {
    const types = sections.map((section) => section.block.type)
    for (const required of rules.requiredBlocks) {
      const accepted = required === 'Hero' ? ['Hero', 'VideoHero'] : [required]
      if (!accepted.some((type) => types.includes(type))) issues.push({ path: 'blocks', message: `A ${rules.label} page needs a "${required}" section.` })
    }
  }
  return issues
}

/** Approval checks for a page type itself (not for a page that uses it). */
export function templateChecks(rules: TemplateRules): { blocking: FieldIssue[]; warnings: FieldIssue[] } {
  const blocking: FieldIssue[] = []
  const warnings: FieldIssue[] = []
  if (!rules.allowedBlocks.length) blocking.push({ path: 'allowedBlocks', message: 'A page type needs at least one allowed section.' })
  for (const required of rules.requiredBlocks) {
    const accepted = required === 'Hero' ? ['Hero', 'VideoHero'] : [required]
    if (!accepted.some((type) => rules.allowedBlocks.includes(type))) {
      blocking.push({ path: 'requiredBlocks', message: `A required "${required}" section must also be allowed.` })
    }
  }
  for (const start of rules.startingBlocks) {
    if (!rules.allowedBlocks.includes(start.type)) {
      blocking.push({ path: 'startingBlocks', message: `A new page can't start with a "${start.type}" section that isn't allowed.` })
    }
  }
  if (!rules.startingBlocks.length) warnings.push({ path: 'startingBlocks', message: 'New pages of this type will start empty. You can add starting sections if you want.' })
  return { blocking, warnings }
}

/** Block types added after the first starter library shipped. Existing templates that already allowed the original set gain these on read. */
export const NEW_LIBRARY_BLOCKS = ['ImpactTiers', 'DonationProgress', 'MatchBanner', 'MatchThermometer', 'StoryBeforeAfter', 'TrustStrip', 'StripeDonation', 'Divider', 'Spacer', 'ButtonGroup', 'LogoCloud', 'ContactDetails', 'Team', 'Testimonials', 'Timeline', 'Pricing', 'Columns', 'PageList', 'Search'] as const

const PREVIOUS_ALL = ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'Stats', 'CardGrid', 'CallToAction', 'FAQ', 'DonationEmbed', 'Embed']
const PREVIOUS_STORY = ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'CallToAction', 'DonationEmbed']

/** Widen stored template rules so upgrades can add new sections without rewriting sealed versions. */
export function withLibraryBlockUpdates(rules: TemplateRules): TemplateRules {
  const have = new Set(rules.allowedBlocks)
  const add: string[] = []
  if (PREVIOUS_ALL.every((type) => have.has(type))) {
    for (const type of NEW_LIBRARY_BLOCKS) if (!have.has(type)) add.push(type)
  } else if (PREVIOUS_STORY.every((type) => have.has(type))) {
    for (const type of ['StoryBeforeAfter', 'TrustStrip', 'Divider', 'Spacer', 'ButtonGroup', 'Search'] as const) if (!have.has(type)) add.push(type)
  }
  if (!add.length) return rules
  return { ...rules, allowedBlocks: [...rules.allowedBlocks, ...add] }
}
