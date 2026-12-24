// Server-side SVG sanitiser for media uploads. Scripts, event handlers, foreign
// objects and external references are stripped. The result is served as image/svg+xml
// with a tight Content-Security-Policy.
import { sanitizeSvgCss, sanitizeSvgInlineStyle } from './css/sanitize'

export const SVG_MAX_BYTES = 1024 * 1024
export const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"

const ALLOWED_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textpath', 'defs', 'clippath', 'mask', 'lineargradient', 'radialgradient',
  'stop', 'use', 'symbol', 'title', 'desc', 'marker', 'pattern', 'filter', 'view',
  'style', 'switch', 'feblend', 'fecolormatrix', 'fecomponenttransfer', 'fecomposite',
  'feconvolvematrix', 'fediffuselighting', 'fedisplacementmap', 'feflood', 'fefunca',
  'fefuncb', 'fefuncg', 'fefuncr', 'fegaussianblur', 'feimage', 'femerge', 'femergenode',
  'femorphology', 'feoffset', 'fepointlight', 'fespecularlighting', 'fespotlight',
  'fetile', 'feturbulence',
])

const ALLOWED_ATTRS = new Set([
  'id', 'class', 'viewbox', 'xmlns', 'xmlns:xlink', 'xmlns:svg', 'version', 'width', 'height',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'dx', 'dy', 'd', 'points',
  'transform', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity',
  'opacity', 'color', 'clip-path', 'clip-rule', 'mask', 'filter', 'display', 'visibility',
  'overflow', 'preserveaspectratio', 'gradientunits', 'gradienttransform', 'spreadmethod',
  'offset', 'stop-color', 'stop-opacity', 'fx', 'fy', 'fr', 'marker-start', 'marker-mid',
  'marker-end', 'markerwidth', 'markerheight', 'refx', 'refy', 'orient', 'markerunits',
  'patternunits', 'patterncontentunits', 'patterntransform', 'filterunits', 'primitiveunits',
  'stddeviation', 'in', 'in2', 'result', 'mode', 'type', 'values', 'operator', 'k1', 'k2', 'k3', 'k4',
  'surfaceScale'.toLowerCase(), 'specularconstant', 'specularexponent', 'azimuth', 'elevation',
  'basefrequency', 'numoctaves', 'seed', 'stitchtiles', 'preservealpha',
  'font-family', 'font-size', 'font-style', 'font-weight', 'font-variant', 'text-anchor',
  'text-decoration', 'letter-spacing', 'word-spacing', 'dominant-baseline', 'alignment-baseline',
  'baseline-shift', 'direction', 'unicode-bidi', 'writing-mode',
  'aria-hidden', 'aria-label', 'role', 'focusable', 'tabindex',
  'href', 'xlink:href', 'xlink:title',
  'style',
])

const URL_ATTRS = new Set(['href', 'xlink:href'])

export function looksLikeSvg(data: Buffer): boolean {
  const start = data.subarray(0, 2048).toString('utf8').replace(/^\uFEFF/, '').trimStart()
  if (start.startsWith('<svg') || start.startsWith('<?xml')) {
    return /<svg[\s>]/i.test(start)
  }
  return false
}

export class SvgSanitiseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SvgSanitiseError'
  }
}

const ATTR_RE = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
const TOKEN_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[\s\S]*?>|<\?[\s\S]*?\?>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)([^>]*?)\s*(\/?)\s*>|([^<]+)/g

const NAMED_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  amp: '&',
}

function decodeNumericEntity(digits: string, radix: 10 | 16, maxLen: number): string {
  const trimmed = digits.replace(/^0+/, '')
  if (!trimmed || trimmed.length > maxLen) return '\uFFFD'
  const cp = Number.parseInt(trimmed, radix)
  if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '\uFFFD'
  return String.fromCodePoint(cp)
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&(?:#[xX]([0-9a-fA-F]+)|#([0-9]+)|(quot|apos|lt|gt|amp));/g, (whole, hex?: string, dec?: string, named?: string) => {
    if (hex !== undefined) return decodeNumericEntity(hex, 16, 6)
    if (dec !== undefined) return decodeNumericEntity(dec, 10, 7)
    return (named ? NAMED_ENTITIES[named] : undefined) ?? whole
  })
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

function sanitizeInlineStyle(value: string): string {
  try {
    return sanitizeSvgInlineStyle(value)
  } catch {
    return ''
  }
}

function isSafeHref(tag: string, value: string): boolean {
  const v = value.trim()
  if (!v) return false
  if (v.startsWith('#')) return true
  if (tag === 'image' || tag === 'feimage') {
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(v.replace(/\s+/g, ''))
  }
  // No external or same-document file references on <use> or anything else.
  return false
}

function isAllowedAttrName(name: string): boolean {
  if (name.startsWith('on')) return false
  if (name.startsWith('xmlns:') && name !== 'xmlns:xlink' && name !== 'xmlns:svg') return false
  return ALLOWED_ATTRS.has(name) || name === 'xmlns'
}

function formatAttr(name: string, tag: string, hasValue: boolean, rawValue: string): string | null {
  const decoded = decodeXmlEntities(rawValue)
  if (name === 'style') {
    const cleanStyle = sanitizeInlineStyle(decoded)
    return cleanStyle ? `style="${escapeAttr(cleanStyle)}"` : null
  }
  if (URL_ATTRS.has(name) && !isSafeHref(tag, decoded)) return null
  if (/javascript:|vbscript:|data:text\/html/i.test(decoded)) return null
  if (name === 'tabindex' && decoded.trim() !== '-1' && decoded.trim() !== '0') return null
  return !hasValue && rawValue === '' ? name : `${name}="${escapeAttr(decoded)}"`
}

function parseAttrs(raw: string, tag: string): string {
  const out: string[] = []
  ATTR_RE.lastIndex = 0
  let m: RegExpExecArray | null
  const seen = new Set<string>()
  while ((m = ATTR_RE.exec(raw))) {
    const name = m[1]!.toLowerCase()
    if (seen.has(name)) continue
    seen.add(name)
    if (!isAllowedAttrName(name)) continue
    const hasValue = m[2] !== undefined || m[3] !== undefined || m[4] !== undefined
    const formatted = formatAttr(name, tag, hasValue, m[2] ?? m[3] ?? m[4] ?? '')
    if (formatted) out.push(formatted)
  }
  return out.length ? ' ' + out.join(' ') : ''
}

function sanitizeStyleText(css: string): string {
  const decoded = decodeXmlEntities(css)
  try {
    const clean = sanitizeSvgCss(decoded)
    return clean.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  } catch {
    return ''
  }
}

const TEXT_TAGS = new Set(['title', 'desc', 'text', 'tspan', 'textpath'])

interface ParseState {
  out: string
  depth: number
  sawSvg: boolean
  stack: string[]
  skipStack: string[]
  styleBuf: string
}

function isIgnoredToken(token: string): boolean {
  return token.startsWith('<!--') || token.startsWith('<?') || token.startsWith('<!DOCTYPE') || token.startsWith('<![CDATA[')
}

function flushStyle(state: ParseState): void {
  state.out += sanitizeStyleText(state.styleBuf)
  state.styleBuf = ''
}

function handleCloseTag(state: ParseState, rawTag: string): void {
  const tag = rawTag.toLowerCase()
  if (state.skipStack.length > 0) {
    const idx = state.skipStack.lastIndexOf(tag)
    if (idx !== -1) state.skipStack.length = idx
    return
  }
  if (!state.stack.length || state.stack[state.stack.length - 1] !== tag) return
  if (tag === 'style') flushStyle(state)
  state.stack.pop()
  state.depth -= 1
  state.out += `</${tag}>`
}

function shouldSkipTag(state: ParseState, tag: string): boolean {
  if (!ALLOWED_TAGS.has(tag)) return true
  if (tag === 'svg' && state.sawSvg && state.depth === 0) return true
  return state.stack[state.stack.length - 1] === 'style'
}

function handleOpenTag(state: ParseState, m: RegExpExecArray): void {
  const tag = m[2]!.toLowerCase()
  const selfClosing = !!m[4] || m[0].trimEnd().endsWith('/>')
  if (state.skipStack.length > 0 || shouldSkipTag(state, tag)) {
    if (!selfClosing) state.skipStack.push(tag)
    return
  }
  if (tag === 'svg') state.sawSvg = true
  if (!state.sawSvg) return
  const attrs = parseAttrs(m[3] ?? '', tag)
  if (selfClosing) {
    state.out += `<${tag}${attrs}/>`
    return
  }
  state.stack.push(tag)
  state.depth += 1
  state.out += `<${tag}${attrs}>`
}

function handleText(state: ParseState, text: string): void {
  if (state.skipStack.length > 0) return
  const current = state.stack[state.stack.length - 1]
  if (current === 'style') state.styleBuf += text
  else if (current && TEXT_TAGS.has(current)) state.out += text.replace(/[<>]/g, '')
}

/** Return sanitised SVG markup, or throw if the file cannot be used. */
export function sanitizeSvg(input: string | Buffer): string {
  const raw = typeof input === 'string' ? input : input.toString('utf8')
  if (Buffer.byteLength(raw, 'utf8') > SVG_MAX_BYTES) throw new SvgSanitiseError('That SVG is too big. Keep it under 1 MB.')
  if (raw.includes('\u0000')) throw new SvgSanitiseError('That SVG could not be used.')
  const text = raw.replace(/^\uFEFF/, '')
  if (!looksLikeSvg(Buffer.from(text))) throw new SvgSanitiseError('That file is not a usable SVG.')

  const state: ParseState = { out: '', depth: 0, sawSvg: false, stack: [], skipStack: [], styleBuf: '' }
  TOKEN_RE.lastIndex = 0
  const src = text.replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<\?xml[\s\S]*?\?>/i, '').trim()
  let m: RegExpExecArray | null
  while ((m = TOKEN_RE.exec(src))) {
    if (isIgnoredToken(m[0])) continue
    if (m[1]) handleCloseTag(state, m[1])
    else if (m[2]) handleOpenTag(state, m)
    else if (m[5] !== undefined) handleText(state, m[5])
  }
  if (!state.sawSvg || !state.out.includes('<svg')) throw new SvgSanitiseError('That SVG could not be used.')
  while (state.stack.length) {
    const open = state.stack.pop()!
    if (open === 'style') flushStyle(state)
    state.out += `</${open}>`
  }
  // Always emit a clean XML declaration-less svg with the svg namespace if missing.
  if (!/\sxmlns=/.test(state.out.slice(0, 200))) {
    state.out = state.out.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  return state.out
}

export function svgPublicName(id: string): string {
  return `${id}.svg`
}
