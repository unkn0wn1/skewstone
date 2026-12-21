import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTHS,
  defaultOutDir,
  parseCompareArgs,
  parseHeight,
  parseHttpUrl,
  parseWidths,
} from '../scripts/compare-widths-args'
import { countsAsVisibleOverflow, type OverflowBox } from '../scripts/compare-widths-overflow'

function box(overrides: Partial<OverflowBox> = {}): OverflowBox {
  return {
    display: 'block',
    visibility: 'visible',
    width: 40,
    height: 20,
    inClosedDetails: false,
    fullyClipped: false,
    right: 400,
    viewportRight: 360,
    ...overrides,
  }
}

describe('parseHttpUrl', () => {
  it('accepts http and https', () => {
    expect(parseHttpUrl('https://old.example.org/about')).toBe('https://old.example.org/about')
    expect(parseHttpUrl('http://127.0.0.1:4173/')).toBe('http://127.0.0.1:4173/')
  })

  it('rejects a missing scheme and a non-http URL', () => {
    expect(() => parseHttpUrl('old.example.org')).toThrow(/not a valid URL/)
    expect(() => parseHttpUrl('file:///tmp/page.html')).toThrow(/http or https/)
  })
})

describe('parseWidths', () => {
  it('reads a comma-separated list and drops duplicates', () => {
    expect(parseWidths('360, 768,360,1366')).toEqual([360, 768, 1366])
  })

  it('rejects empty, fractional and out-of-range widths', () => {
    expect(() => parseWidths('')).toThrow(/empty/)
    expect(() => parseWidths('390.5')).toThrow(/whole-pixel/)
    expect(() => parseWidths('0')).toThrow(/outside/)
    expect(() => parseWidths('9000')).toThrow(/outside/)
  })
})

describe('parseHeight', () => {
  it('allows 0 for a full-page capture', () => {
    expect(parseHeight('0')).toBe(0)
    expect(parseHeight('2400')).toBe(2400)
  })

  it('rejects a negative or non-integer height', () => {
    expect(() => parseHeight('-1')).toThrow(/whole number/)
    expect(() => parseHeight('12.5')).toThrow(/whole number/)
  })
})

describe('parseCompareArgs', () => {
  it('defaults widths and height when two URLs are given', () => {
    const args = parseCompareArgs(['https://old.example.org/', 'https://new.example.org/'])
    expect(args.urls).toEqual(['https://old.example.org/', 'https://new.example.org/'])
    expect(args.widths).toEqual([...DEFAULT_WIDTHS])
    expect(args.height).toBe(DEFAULT_HEIGHT)
    expect(args.dismiss).toBeNull()
  })

  it('accepts a single URL and optional flags', () => {
    const args = parseCompareArgs([
      'https://new.example.org/',
      '--widths', '390,1280',
      '--height', '0',
      '--out', './shots',
      '--dismiss', '#CybotCookiebotDialog',
    ])
    expect(args.urls).toEqual(['https://new.example.org/'])
    expect(args.widths).toEqual([390, 1280])
    expect(args.height).toBe(0)
    expect(args.out).toBe('./shots')
    expect(args.dismiss).toBe('#CybotCookiebotDialog')
  })

  it('rejects a missing URL, a third URL, and a bad flag value', () => {
    expect(() => parseCompareArgs([])).toThrow(/one URL/)
    expect(() => parseCompareArgs(['https://a.example/', 'https://b.example/', 'https://c.example/'])).toThrow(/two URLs/)
    expect(() => parseCompareArgs(['https://a.example/', '--widths'])).toThrow(/needs a value/)
    expect(() => parseCompareArgs(['https://a.example/', '--nope'])).toThrow(/Unknown flag/)
  })
})

describe('defaultOutDir', () => {
  it('puts a timestamped folder under ./compare', () => {
    expect(defaultOutDir(new Date('2026-12-21T16:57:00.000Z'))).toBe('./compare/2026-12-21T16-57-00-000')
  })
})

describe('countsAsVisibleOverflow', () => {
  it('counts a visible box that sticks out past the viewport', () => {
    expect(countsAsVisibleOverflow(box())).toBe(true)
  })

  it('ignores hidden, empty, closed-details and clipped boxes', () => {
    expect(countsAsVisibleOverflow(box({ display: 'none' }))).toBe(false)
    expect(countsAsVisibleOverflow(box({ visibility: 'hidden' }))).toBe(false)
    expect(countsAsVisibleOverflow(box({ width: 0 }))).toBe(false)
    expect(countsAsVisibleOverflow(box({ height: 0 }))).toBe(false)
    expect(countsAsVisibleOverflow(box({ inClosedDetails: true }))).toBe(false)
    expect(countsAsVisibleOverflow(box({ fullyClipped: true }))).toBe(false)
    expect(countsAsVisibleOverflow(box({ right: 360 }))).toBe(false)
  })
})
