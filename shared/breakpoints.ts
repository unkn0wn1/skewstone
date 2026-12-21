// Responsive widths for published pages. Min-width values; the matching max-width is one pixel less,
// so a width never matches both the narrow and the wide rule. Shared code imports nothing from server/ or app/.
import type { FieldIssue } from './issues'

/** Min-width of each step. Layouts switch here. */
export const BREAKPOINTS = {
  sm: 480,
  md: 700,
  lg: 1024,
  xl: 1200,
} as const

export type BreakpointName = keyof typeof BREAKPOINTS

export const BREAKPOINT_NAMES = ['sm', 'md', 'lg', 'xl'] as const satisfies readonly BreakpointName[]

/** Max-width that pairs with a min-width step: 479, 699, 1023, 1199. */
export function breakpointMax(name: BreakpointName): number {
  return BREAKPOINTS[name] - 1
}

const MIN_WIDTHS = new Set<number>(BREAKPOINT_NAMES.map((name) => BREAKPOINTS[name]))
const MAX_WIDTHS = new Set<number>(BREAKPOINT_NAMES.map((name) => breakpointMax(name)))

const SCALE_LIST = BREAKPOINT_NAMES.map((name) => BREAKPOINTS[name]).join(', ')

/** CSS length to pixels. rem and em use 16px. Other units return null. */
export function cssLengthPx(value: number, unit: string): number | null {
  const u = unit.toLowerCase()
  if (u === 'px' || u === '') return value
  if (u === 'rem' || u === 'em') return value * 16
  return null
}

function onScale(kind: 'min' | 'max', px: number): boolean {
  const rounded = Math.round(px)
  if (Math.abs(px - rounded) > 0.01) return false
  return kind === 'min' ? MIN_WIDTHS.has(rounded) : MAX_WIDTHS.has(rounded)
}

function warningFor(px: number): string {
  const width = Number.isInteger(px) ? String(px) : String(Math.round(px * 100) / 100)
  return `This uses a ${width}px screen width. Skewstone's sections change at ${SCALE_LIST.replace(/, (\d+)$/, ' and $1')}px; using the same widths keeps the header, footer and sections switching together.`
}

const WIDTH_IN_MEDIA = /(?:(min|max)-width)\s*:\s*([\d.]+)\s*(px|r?em)?/gi

/**
 * Off-scale min-width / max-width values in @media rules. One warning per distinct pixel width.
 * prefers-reduced-motion and other features are ignored. Does not reject the CSS.
 */
export function offScaleBreakpointWarnings(css: string, path: string): FieldIssue[] {
  if (!css.trim()) return []
  const seen = new Set<number>()
  const warnings: FieldIssue[] = []
  const media = /@media\b([^{]*)\{/gi
  let block: RegExpExecArray | null
  while ((block = media.exec(css))) {
    const query = block[1] ?? ''
    WIDTH_IN_MEDIA.lastIndex = 0
    let hit: RegExpExecArray | null
    while ((hit = WIDTH_IN_MEDIA.exec(query))) {
      const kind = hit[1]!.toLowerCase() === 'max' ? 'max' : 'min'
      const raw = Number(hit[2])
      if (!Number.isFinite(raw)) continue
      const px = cssLengthPx(raw, hit[3] ?? 'px')
      if (px === null) continue
      if (onScale(kind, px)) continue
      const key = Math.round(px * 100) / 100
      if (seen.has(key)) continue
      seen.add(key)
      warnings.push({ path, message: warningFor(px) })
    }
  }
  return warnings
}
