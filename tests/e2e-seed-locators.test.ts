// The repo has no ESLint. This scan is the check that a new e2e locator cannot repeat the
// "Winter appeal" / "Winter appeal review" substring collision.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SEEDED_PAGE_TITLES } from './e2e/owned-page'

const e2eDir = fileURLToPath(new URL('./e2e', import.meta.url))

export interface LocatorHit {
  line: number
  detail: string
}

function stripComments(src: string): string {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    const n = src[i + 1]
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' '
        i++
      }
      continue
    }
    if (c === '/' && n === '*') {
      out += '  '
      i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' '
        i++
      }
      if (i < src.length) {
        out += '  '
        i += 2
      }
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const end = endOfString(src, i)
      out += src.slice(i, end)
      i = end
      continue
    }
    out += c
    i++
  }
  return out
}

function endOfString(src: string, start: number): number {
  const quote = src[start]!
  let i = start + 1
  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2
      continue
    }
    if (src[i] === quote) return i + 1
    i++
  }
  return i
}

function endOfRegex(src: string, start: number): number {
  let i = start + 1
  let klass = false
  while (i < src.length) {
    const c = src[i]!
    if (c === '\\') {
      i += 2
      continue
    }
    if (c === '\n') return i
    if (c === '[') klass = true
    else if (c === ']') klass = false
    else if (c === '/' && !klass) {
      i++
      while (i < src.length && /[a-z]/i.test(src[i]!)) i++
      return i
    }
    i++
  }
  return i
}

function isRegexStart(src: string, index: number): boolean {
  let i = index - 1
  while (i >= 0 && /\s/.test(src[i]!)) i--
  if (i < 0) return true
  return !/[\w$)\]]/.test(src[i]!)
}

function sliceCall(src: string, openParen: number): { args: string; end: number } {
  let depth = 0
  for (let i = openParen; i < src.length; i++) {
    const c = src[i]!
    if (c === "'" || c === '"' || c === '`') {
      i = endOfString(src, i) - 1
      continue
    }
    if (c === '/' && isRegexStart(src, i)) {
      i = endOfRegex(src, i) - 1
      continue
    }
    if (c === '(') depth++
    else if (c === ')') {
      depth--
      if (depth === 0) return { args: src.slice(openParen + 1, i), end: i }
    }
  }
  return { args: src.slice(openParen + 1), end: src.length }
}

interface Lit {
  kind: 'string' | 'regex'
  value: string
  source: string
  flags: string
}

function literals(args: string): Lit[] {
  const found: Lit[] = []
  for (let i = 0; i < args.length; i++) {
    const c = args[i]!
    if (c === "'" || c === '"' || c === '`') {
      const end = endOfString(args, i)
      const raw = args.slice(i + 1, end - 1)
      if (!(c === '`' && raw.includes('${'))) found.push({ kind: 'string', value: raw, source: raw, flags: '' })
      i = end - 1
      continue
    }
    if (c === '/' && isRegexStart(args, i)) {
      const end = endOfRegex(args, i)
      const body = args.slice(i, end)
      const close = body.lastIndexOf('/')
      if (close > 0) {
        found.push({ kind: 'regex', value: body.slice(1, close), source: body.slice(1, close), flags: body.slice(close + 1) })
      }
      i = end - 1
    }
  }
  return found
}

function isSeedTitle(value: string): boolean {
  const folded = value.trim().toLowerCase()
  return SEEDED_PAGE_TITLES.some((title) => title.toLowerCase() === folded)
}

function anchoredToSeed(source: string): boolean {
  return SEEDED_PAGE_TITLES.some((title) => {
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return source === `^${escaped}$`
  })
}

function regexMatchesSeed(source: string, flags: string): boolean {
  if (anchoredToSeed(source)) return false
  let re: RegExp
  try {
    re = new RegExp(source, flags)
  } catch {
    return false
  }
  return SEEDED_PAGE_TITLES.some((title) => {
    re.lastIndex = 0
    return re.test(title)
  })
}

function looseLiteral(lit: Lit, args: string): boolean {
  if (lit.kind === 'string') {
    if (!isSeedTitle(lit.value)) return false
    return !/\bexact\s*:\s*true\b/.test(args)
  }
  return regexMatchesSeed(lit.source, lit.flags)
}

function lineAt(src: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < src.length; i++) if (src[i] === '\n') line++
  return line
}

const LOCATOR_FNS = /\b(getByRole|getByText|getByLabel|getByPlaceholder|getByAltText|getByTitle|locator)\s*\(/g

/** Loose Playwright text locators whose text is a seeded page title. Exact string matches and fully anchored regexes are allowed. */
export function looseSeedLocators(src: string): LocatorHit[] {
  const code = stripComments(src)
  const hits: LocatorHit[] = []
  for (const match of code.matchAll(LOCATOR_FNS)) {
    const fn = match[1]!
    const open = match.index! + match[0].length - 1
    const { args } = sliceCall(code, open)
    for (const lit of literals(args)) {
      if (fn === 'locator') {
        if (lit.kind === 'string' && /^text=(?!["'])/.test(lit.value) && isSeedTitle(lit.value.slice('text='.length))) {
          hits.push({ line: lineAt(code, match.index!), detail: `${fn}(${args.trim().slice(0, 140)})` })
        }
        continue
      }
      if (!looseLiteral(lit, args)) continue
      hits.push({ line: lineAt(code, match.index!), detail: `${fn}(${args.trim().slice(0, 140)})` })
      break
    }
  }
  const hasText = /\bhasText\s*:/g
  for (const match of code.matchAll(hasText)) {
    const after = code.slice(match.index! + match[0].length)
    const lit = literals(after.slice(0, 200))[0]
    if (!lit) continue
    const loose = lit.kind === 'string' ? isSeedTitle(lit.value) : regexMatchesSeed(lit.source, lit.flags)
    if (loose) hits.push({ line: lineAt(code, match.index!), detail: `hasText: ${lit.kind === 'string' ? lit.value : `/${lit.source}/`}` })
  }
  return hits
}

function specFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...specFiles(full))
    else if (name.endsWith('.spec.ts')) out.push(full)
  }
  return out
}

describe('e2e locators for seeded page titles', () => {
  it('rejects a substring match on Home or Winter appeal', () => {
    expect(looseSeedLocators(`page.getByRole('link', { name: 'Winter appeal' })`)).toHaveLength(1)
    expect(looseSeedLocators(`page.getByRole('heading', { name: 'Winter appeal' })`)).toHaveLength(1)
    expect(looseSeedLocators(`page.getByText('Home')`)).toHaveLength(1)
    expect(looseSeedLocators(`page.getByRole('link', { name: /Winter appeal/ })`)).toHaveLength(1)
    expect(looseSeedLocators(`page.locator('article').filter({ hasText: 'Winter appeal' })`)).toHaveLength(1)
    expect(looseSeedLocators(`page.locator('text=Home')`)).toHaveLength(1)
  })

  it('allows an exact accessible name, and ignores text that is not a locator', () => {
    expect(looseSeedLocators(`page.getByRole('heading', { level: 2, name: 'Winter appeal', exact: true })`)).toEqual([])
    expect(looseSeedLocators(`page.getByRole('link', { name: 'Home', exact: true })`)).toEqual([])
    expect(looseSeedLocators(`page.getByRole('heading', { name: /^Winter appeal$/ })`)).toEqual([])
    expect(looseSeedLocators(`page.getByRole('link', { name: 'Winter appeal review' })`)).toEqual([])
    expect(looseSeedLocators(`page.getByRole('heading', { name: /Published: Winter appeal review/ })`)).toEqual([])
    expect(looseSeedLocators(`emptyPageDoc('Home')`)).toEqual([])
    expect(looseSeedLocators(`await page.keyboard.press('Home')`)).toEqual([])
    expect(looseSeedLocators(`// page.getByRole('link', { name: 'Winter appeal' })\nconst n = 1`)).toEqual([])
    expect(looseSeedLocators(`page.getByRole('link').filter({ has: page.getByRole('heading', { level: 2, name: 'Winter appeal', exact: true }) })`)).toEqual([])
  })

  it('the e2e specs have no loose seeded-title locator', () => {
    const hits: string[] = []
    for (const file of specFiles(e2eDir)) {
      const src = readFileSync(file, 'utf8')
      for (const hit of looseSeedLocators(src)) hits.push(`${relative(e2eDir, file)}:${hit.line}: ${hit.detail}`)
    }
    expect(hits).toEqual([])
  })
})
