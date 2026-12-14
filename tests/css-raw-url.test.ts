// The raw-URL scan replaced a regex. This file keeps that regex as the oracle.
// Short strings only: a long run of letters makes the regex quadratic.
import { describe, expect, it } from 'vitest'
import { rawUrlTokens, sanitizeCss, SITE_CSS_MAX_BYTES } from '../shared/css/sanitize'

const RAW_URL = /[a-z][a-z0-9+.-]*:\/\/[^\s)'"]*|\/\/[^\s)'"]*|data:[^\s)'"]*|https?:[^\s)'"]*/gi

function oracleTokens(value: string): string[] {
  return [...value.matchAll(new RegExp(RAW_URL.source, 'gi'))].map((match) => match[0])
}

const CASES: Array<[string, string]> = [
  ['empty', ''],
  ['mixed-case https', 'HtTpS:'],
  ['xdata', 'xdata:'],
  ['xhttps', 'xhttps://'],
  ['scheme punctuation', 'a-b+c.d://'],
  ['digit before a scheme', '1https://example'],
  ['slash-slash at the start', '//cdn.example/a'],
  ['slash-slash at the end', 'abc//'],
  ['slash-slash alone', '//'],
  ['back-to-back across a space', 'https://a.com http://b.com'],
  ['back-to-back across a paren', 'https://a.com)data:image/png,xx'],
  ['back-to-back across a quote', 'http://a"//b'],
  ['back-to-back across an apostrophe', "https://a.com'//b"],
  ['ends at a space', 'https://evil.example/a.png more'],
  ['ends at )', 'https://evil.example/a.png)'],
  ["ends at '", "https://evil.example/a.png'"],
  ['ends at "', 'https://evil.example/a.png"'],
  ['capital i with dot before a scheme', '\u0130https://x'],
  ['latin e acute before a scheme', '\u00e9https://x'],
  ['greek alpha before a scheme', '\u03b1://host'],
  ['non-ASCII in the trailer', 'https://x\u00e9'],
]

const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+.-:/ )\'"'
const CORPUS_SEED = 0x5a17c0de
const CORPUS_SIZE = 3000

function corpus(): string[] {
  let state = CORPUS_SEED
  const next = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state
  }
  const out: string[] = []
  for (let n = 0; n < CORPUS_SIZE; n++) {
    const len = next() % 33
    let value = ''
    for (let i = 0; i < len; i++) value += ALPHABET[next() % ALPHABET.length]!
    out.push(value)
  }
  return out
}

describe('raw URL tokens match the regex they replaced', () => {
  it.each(CASES)('%s', (_name, value) => {
    expect(rawUrlTokens(value)).toEqual(oracleTokens(value))
  })

  it('matches a seeded corpus of short strings', () => {
    const values = corpus()
    expect(values).toHaveLength(CORPUS_SIZE)
    expect(new Set(values).size).toBeGreaterThan(CORPUS_SIZE / 2)
    for (const value of values) expect(rawUrlTokens(value)).toEqual(oracleTokens(value))
  })
})

describe('a full-size custom property', () => {
  it('sanitises a 32KB value', () => {
    const wrapper = '.budget{--pad:}'
    const css = `.budget{--pad:${'a'.repeat(SITE_CSS_MAX_BYTES - wrapper.length)}}`
    expect(Buffer.byteLength(css, 'utf8')).toBe(SITE_CSS_MAX_BYTES)
    expect(sanitizeCss(css, { scope: 'site', mode: 'emit' })).toBe(css)
  })
})
