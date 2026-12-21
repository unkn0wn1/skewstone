// Parse and validate `compare-widths` command-line arguments.

export const DEFAULT_WIDTHS = [360, 390, 768, 1024, 1366, 1920] as const
export const DEFAULT_HEIGHT = 2400
export const USAGE = `Usage: npm run compare-widths -- <reference-url> [skewstone-url] [--widths 360,390,768,1024,1366,1920] [--height 2400] [--out ./compare] [--dismiss "<css selector>"]`

const WIDTH_MIN = 1
const WIDTH_MAX = 7680
const HEIGHT_MAX = 30_000

export interface CompareArgs {
  urls: string[]
  widths: number[]
  height: number
  out: string | null
  dismiss: string | null
  help: boolean
}

export function parseHttpUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`"${raw}" is not a valid URL.`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`"${raw}" must be an http or https URL.`)
  }
  return url.href
}

export function parseWidths(raw: string): number[] {
  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean)
  if (!parts.length) throw new Error('Width list is empty. Pass comma-separated pixel widths, such as 360,768,1366.')
  const widths: number[] = []
  for (const part of parts) {
    if (!/^\d+$/.test(part)) throw new Error(`"${part}" is not a whole-pixel width.`)
    const width = Number(part)
    if (width < WIDTH_MIN || width > WIDTH_MAX) {
      throw new Error(`Width ${width} is outside ${WIDTH_MIN}–${WIDTH_MAX} pixels.`)
    }
    if (!widths.includes(width)) widths.push(width)
  }
  return widths
}

export function parseHeight(raw: string): number {
  if (!/^\d+$/.test(raw.trim())) throw new Error(`Height "${raw}" must be a whole number of pixels (0 = full page).`)
  const height = Number(raw)
  if (height > HEIGHT_MAX) throw new Error(`Height ${height} is above ${HEIGHT_MAX} pixels.`)
  return height
}

function takeFlag(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('-')) throw new Error(`${flag} needs a value.`)
  return value
}

export function parseCompareArgs(argv: readonly string[]): CompareArgs {
  const urls: string[] = []
  let widths: number[] = [...DEFAULT_WIDTHS]
  let height = DEFAULT_HEIGHT
  let out: string | null = null
  let dismiss: string | null = null
  let help = false

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    if (token === '--help' || token === '-h') {
      help = true
      continue
    }
    if (token === '--widths') {
      widths = parseWidths(takeFlag(argv as string[], i, '--widths'))
      i++
      continue
    }
    if (token === '--height') {
      height = parseHeight(takeFlag(argv as string[], i, '--height'))
      i++
      continue
    }
    if (token === '--out') {
      out = takeFlag(argv as string[], i, '--out')
      i++
      continue
    }
    if (token === '--dismiss') {
      dismiss = takeFlag(argv as string[], i, '--dismiss')
      i++
      continue
    }
    if (token.startsWith('-')) throw new Error(`Unknown flag ${token}.\n${USAGE}`)
    urls.push(parseHttpUrl(token))
  }

  if (help) return { urls, widths, height, out, dismiss, help }
  if (urls.length < 1 || urls.length > 2) {
    throw new Error(`Pass one URL to photograph, or two URLs to compare.\n${USAGE}`)
  }
  return { urls, widths, height, out, dismiss, help }
}

export function defaultOutDir(now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace(/Z$/, '')
  return `./compare/${stamp}`
}

export function hostOf(url: string): string {
  return new URL(url).host
}
