// Checks before review. See docs/17-testing-and-budgets.md#checks-before-review.
// v1 covers the checks that can be done on the JSON alone. Speed, contrast and link checks need the
// rendered page and run as jobs later.
import type { FieldIssue } from './issues'
import type { PageDoc } from './page'
import type { BlockRegistry } from './blocks/registry'
import { sectionOwnProps } from './blocks/columns'
import { eachBlock } from './blocks/walk'
import { checkTemplateRules, type TemplateRules } from './templates'
import { cssCautionWarnings } from './css/cautions'
import { DEFAULT_CHECK_LEVELS, type CheckLevel, type CheckLevels } from './choices'
import { imageHasAlt, type ImageAltSource } from './image-ref'
import { coverToneDrawn, heroHeadline, heroIsCover, openHeroUnusedOptions } from './hero-options'

export interface CheckResult {
  blocking: FieldIssue[]
  warnings: FieldIssue[]
}

const PLACEHOLDERS = [/lorem ipsum/i, /\[(headline|heading|title|text|name|image|link|placeholder)\]/i, /\bTODO\b/, /\bTBC\b/, /\bxxx+\b/i]

export function looksLikePlaceholder(text: string): boolean {
  return PLACEHOLDERS.some((re) => re.test(text))
}
const VAGUE_LINK_TEXT = /^(click here|here|read more|more|link)$/i

function coverToneWarning(props: Record<string, unknown>, path: string): FieldIssue | null {
  if (props.tone !== 'neutral' && props.tone !== 'accent') return null
  if (coverToneDrawn(props)) return null
  return {
    path: `${path}.tone`,
    message: 'A cover hero does not draw the tone. Neutral and accent colour a split or a text hero. The value stays stored.',
  }
}

function unusedOptionWarning(props: Record<string, unknown>, path: string): FieldIssue | null {
  const unused = openHeroUnusedOptions(props)
  if (!unused.length) return null
  const list = joinedFields(unused)
  const plural = unused.length > 1
  return {
    path: `${path}.${unused[0]}`,
    message: `A ${props.layout} hero does not draw ${list}. Use a cover for ${plural ? 'those' : 'that'}, or clear ${plural ? 'them' : 'it'}. The ${plural ? 'values stay' : 'value stays'} stored.`,
  }
}

function headlineWarning(props: Record<string, unknown>, path: string): FieldIssue | null {
  if (heroHeadline(props) === 'lines') return null
  if (typeof props.subheading === 'string' && props.subheading.trim()) return null
  return {
    path: `${path}.headline`,
    message: 'A run-in or side-by-side headline needs a subheading. The heading stays the h1.',
  }
}

function photoSizeWarning(props: Record<string, unknown>, path: string): FieldIssue | null {
  if (props.size !== 'photo' || !heroIsCover(props)) return null
  const mode = props.mode
  if (mode !== 'video' && mode !== 'image-carousel' && mode !== 'video-carousel') return null
  return {
    path: `${path}.size`,
    message: 'Photo height is drawn on a still cover. A video or a carousel keeps its own height. The value stays stored.',
  }
}

function openHeroUnused(props: Record<string, unknown>): string[] {
  const unused: string[] = []
  const mode = props.mode
  if (mode === 'video' || mode === 'image-carousel' || mode === 'video-carousel') unused.push('mode')
  if (typeof props.video === 'string' && props.video) unused.push('video')
  if (props.poster && typeof props.poster === 'object') unused.push('poster')
  if (Array.isArray(props.slides) && props.slides.length > 0) unused.push('slides')
  return unused
}

function joinedFields(names: string[]): string {
  if (names.length === 1) return names[0]!
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** A cover stores tone and does not draw it. Split and text store mode, video, poster and slides and do not draw them. */
function heroFieldWarnings(type: string, props: Record<string, unknown>, path: string): FieldIssue[] {
  if (type !== 'Hero') return []
  const warnings: FieldIssue[] = []
  const headline = headlineWarning(props, path)
  if (headline) warnings.push(headline)
  if (props.layout !== 'split' && props.layout !== 'text') {
    const tone = coverToneWarning(props, path)
    if (tone) warnings.push(tone)
    const photo = photoSizeWarning(props, path)
    if (photo) warnings.push(photo)
    return warnings
  }
  const unused = openHeroUnused(props)
  if (unused.length) {
    const list = joinedFields(unused)
    const plural = unused.length > 1
    warnings.push({
      path: `${path}.${unused[0]}`,
      message: `A ${props.layout} hero does not draw ${list}. Use a cover for ${plural ? 'those' : 'that'}, or clear ${plural ? 'them' : 'it'}. The ${plural ? 'values stay' : 'value stays'} stored.`,
    })
  }
  const options = unusedOptionWarning(props, path)
  if (options) warnings.push(options)
  return warnings
}

function walk(value: unknown, path: string, visit: (value: unknown, path: string) => void) {
  visit(value, path)
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}.${i}`, visit))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`, visit)
}

function isImageRef(value: unknown): value is { media: string; alt?: string; decorative?: boolean } {
  return !!value && typeof value === 'object' && typeof (value as { media?: unknown }).media === 'string' && (value as { media: string }).media.startsWith('med_')
}

interface RtNode {
  type: string
  level?: number
  text?: string
  marks?: { type: string }[]
  content?: RtNode[]
}

function isRichText(value: unknown): value is { type: 'doc'; content: RtNode[] } {
  return !!value && typeof value === 'object' && (value as { type?: unknown }).type === 'doc' && Array.isArray((value as { content?: unknown }).content)
}

function textOf(node: RtNode): string {
  if (node.type === 'text') return node.text ?? ''
  return (node.content ?? []).map(textOf).join('')
}

/**
 * Checks before publishing. Each owner-choosable check goes to blocking, warnings or nowhere by its level
 * (Settings › Choices, shared/choices.ts). Blocking issues can still be published anyway with a reason.
 * `library` is the alt text and decorative flag of photos the page names. A placement with no alt of its
 * own uses those. Without a library, only the alt text stored on the placement counts.
 */
export function runChecks(doc: PageDoc, registry: BlockRegistry, rules: TemplateRules | null, levels: CheckLevels = DEFAULT_CHECK_LEVELS, library?: ReadonlyMap<string, ImageAltSource>): CheckResult {
  const blocking: FieldIssue[] = []
  const warnings: FieldIssue[] = []
  const add = (level: CheckLevel, issue: FieldIssue) => {
    if (level === 'block') blocking.push(issue)
    else if (level === 'warn') warnings.push(issue)
  }

  if (rules) {
    const issues = checkTemplateRules([...eachBlock(doc.blocks)], rules, { enforceRequired: true })
    // Blocking mode: validatePageDoc already refuses sections that aren't allowed, so only "required" issues are added here.
    for (const issue of issues) if (levels.pageTypeRules === 'warn' || issue.path === 'blocks') add(levels.pageTypeRules, issue)
  }

  for (const visit of eachBlock(doc.blocks)) {
    const block = visit.block
    const props = sectionOwnProps(block)
    const base = `${visit.path}.props`
    const def = registry.get(block.type)
    if (!def && block.type.includes('/')) {
      warnings.push({ path: `${visit.path}.type`, message: 'Plugin missing. This section is left out of the published page.' })
    }

    for (const prop of def?.headingProps ?? []) {
      const value = props[prop]
      if (typeof value === 'string' && value.trim() === '') add(levels.emptyHeadings, { path: `${base}.${prop}`, message: 'This heading is empty. Add text or remove it.' })
    }

    walk(props, base, (value, path) => {
      if (isImageRef(value) && !imageHasAlt(value, library?.get(value.media))) {
        add(levels.altText, { path, message: 'This photo needs a short description (alt text), or mark it as decorative.' })
      }
      if (typeof value === 'string' && looksLikePlaceholder(value)) {
        add(levels.placeholders, { path, message: 'This looks like placeholder text. Replace it before publishing.' })
      }
      if (isRichText(value)) {
        let lastLevel = 1
        value.content.forEach((node, n) => {
          if (node.type === 'heading') {
            const level = node.level ?? 2
            if (textOf(node).trim() === '') add(levels.emptyHeadings, { path: `${path}.content.${n}`, message: 'This heading is empty.' })
            if (level > lastLevel + 1) add(levels.headingOrder, { path: `${path}.content.${n}`, message: `Heading levels skip from ${lastLevel} to ${level}. Use level ${lastLevel + 1}.` })
            lastLevel = level
          }
        })
      }
      if (value && typeof value === 'object' && (value as RtNode).type === 'text') {
        const node = value as RtNode
        if (node.marks?.some((m) => m.type === 'link') && VAGUE_LINK_TEXT.test((node.text ?? '').trim())) {
          warnings.push({ path, message: `Link text "${node.text}" doesn't say where it goes. Describe the destination.` })
        }
      }
      if (value && typeof value === 'object' && 'label' in value && 'href' in value) {
        const label = String((value as { label: unknown }).label ?? '')
        if (VAGUE_LINK_TEXT.test(label.trim())) warnings.push({ path, message: `Button text "${label}" doesn't say what it does.` })
      }
    })

    warnings.push(...heroFieldWarnings(block.type, props, base))
    warnings.push(...cssCautionWarnings(block.css ?? '', `${visit.path}.css`))
  }

  if (looksLikePlaceholder(doc.title)) add(levels.placeholders, { path: 'title', message: 'The page title looks like placeholder text.' })
  if (!doc.seo.description) warnings.push({ path: 'seo.description', message: 'Add a short description for search engines and social media.' })
  const seoTitle = doc.seo.title ?? doc.title
  if (seoTitle.length > 60) warnings.push({ path: 'seo.title', message: 'Search engines may cut off titles over 60 characters.' })

  return { blocking, warnings }
}
