// Logic-less plugin templates. The compiler returns a VNode function and does not import the page renderer.
import { h, type VNode } from 'vue'
import { isSafeHref } from '../richtext'
import type { CompiledField } from './schema-subset'
import type { ComputedField } from './manifest'
import { computeMoney, computePercent, computeSvgScale, readPath, type ComputedValue } from './compute'
import {
  CLASS_ID,
  FILL_KEYS,
  NUMERIC_ATTRS,
  VOID_TAGS,
  canonicalAttr,
  canonicalTag,
  pluginElementId,
  type TemplateSurface,
} from './html-allow'

export class TemplateRejected extends Error {
  readonly line: number
  readonly column: number

  constructor(line: number, column: number, message: string) {
    super(message)
    this.name = 'TemplateRejected'
    this.line = line > 0 ? line : 1
    this.column = column > 0 ? column : 1
  }
}

export interface TemplateHooks {
  richtext: (value: unknown) => VNode | VNode[] | null
  image: (value: unknown, slot: { width: number; height: number }) => VNode | null
  /** `plain` draws the same link without the button class. */
  link: (value: unknown, plain?: boolean) => VNode | null
}

export interface TemplateData {
  props: Record<string, unknown>
  computed: Record<string, ComputedValue>
  settings: Record<string, unknown>
  sectionId: string
  blockSlug: string
}

/** A setting the template may name. Same shape as a prop field, including list children. */
export type TemplateSetting = CompiledField

export interface CompileTemplateInput {
  fields: CompiledField[]
  computed: ComputedField[]
  settings?: TemplateSetting[]
  imageSlots?: Record<string, { width: number; height: number }>
  /** Chrome templates may use header and footer tags, links, and three nested menu lists. */
  surface?: TemplateSurface
}

const SAFE_REL = new Set(['noopener', 'noreferrer', 'nofollow', 'me'])

export type CompiledTemplate = (data: TemplateData, hooks: TemplateHooks) => VNode

const SECTION_KINDS = new Set<ValueKind>(['list', 'boolean', 'string', 'enum', 'image', 'link', 'richtext', 'number'])
const HELPERS = new Set(['money', 'percent', 'svg-scale', 'richtext', 'image', 'link', 'textlink'])
const ELEMENT_HELPERS = new Set(['richtext', 'image', 'link', 'textlink'])
const NUMBER_HELPERS = new Set(['percent', 'svg-scale'])
const LOCAL_URL = /^url\(\s*#([A-Za-z0-9_:-]{1,64})\s*\)$/
const NUMERIC_LITERAL = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/

type Expr =
  | { kind: 'path'; path: string }
  | { kind: 'helper'; name: string; args: Arg[] }

type Arg = { kind: 'path'; path: string } | { kind: 'int'; value: number }

/** One class token, a prefixed binding, or a conditional run of tokens. Pieces are separated by one space. */
type ClassPiece =
  | { kind: 'text'; text: string }
  | { kind: 'bind'; prefix: string; path: string }
  | { kind: 'when'; path: string; inverse: boolean; tokens: string[] }

type ClassBind = { kind: 'class-bind'; pieces: ClassPiece[] }

/** `href="mailto:{{path}}"` or `href="tel:{{path}}"`. The field is sanitised when the page is drawn. */
type PrefixedHref = { kind: 'prefixed-href'; scheme: 'mailto' | 'tel'; path: string }

const CLASS_PIECE_MAX = 12
const TOKEN_CLIP = 40

type AttrValue = string | Expr | ClassBind | PrefixedHref

type Attr = { name: string; value: AttrValue; line: number; column: number }

type CondAttrs = { path: string; inverse: boolean; attrs: Attr[]; line: number; column: number }

function isClassBind(value: AttrValue): value is ClassBind {
  return typeof value !== 'string' && value.kind === 'class-bind'
}

function isPrefixedHref(value: AttrValue): value is PrefixedHref {
  return typeof value !== 'string' && value.kind === 'prefixed-href'
}

type AstNode =
  | { kind: 'text'; text: string }
  | { kind: 'mustache'; expr: Expr; line: number; column: number }
  | { kind: 'element'; tag: string; attrs: Attr[]; condAttrs: CondAttrs[]; children: AstNode[] }
  | { kind: 'section'; name: string; inverse: boolean; children: AstNode[]; line: number; column: number }

interface ParseFrame {
  endTag: string | null
  section: string | null
  sectionSigil: '#' | '^' | null
  inSvg: boolean
}

/** Keep a rejected token out of a message. Control characters are dropped and the rest is clipped. */
function clipToken(text: string): string {
  const flat = text.replace(/[\u0000-\u001f\u007f]/g, '').replace(/"/g, "'")
  return flat.length <= TOKEN_CLIP ? flat : flat.slice(0, TOKEN_CLIP)
}

type ValueKind = 'string' | 'number' | 'boolean' | 'enum' | 'link' | 'image' | 'richtext' | 'list' | 'object' | 'fill'

interface ScopeFields {
  item: CompiledField[] | null
  listName: string | null
}

class Parser {
  private i = 0
  private line = 1
  private column = 1

  constructor(
    private readonly source: string,
    private readonly surface: TemplateSurface = 'section',
  ) {}

  parse(): AstNode[] {
    return this.parseContent({ endTag: null, section: null, sectionSigil: null, inSvg: false })
  }

  private pos(): { line: number; column: number } {
    return { line: this.line, column: this.column }
  }

  private eof(): boolean {
    return this.i >= this.source.length
  }

  private peek(): string {
    return this.source[this.i] ?? ''
  }

  private startsWith(text: string): boolean {
    return this.source.startsWith(text, this.i)
  }

  private bump(): string {
    const ch = this.source[this.i] ?? ''
    this.i += 1
    if (ch === '\n') {
      this.line += 1
      this.column = 1
    } else this.column += 1
    return ch
  }

  private fail(at: { line: number; column: number }, message: string): never {
    throw new TemplateRejected(at.line, at.column, message)
  }

  private skipSpace(): void {
    while (!this.eof()) {
      const ch = this.peek()
      if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') return
      this.bump()
    }
  }

  private expect(text: string, at: { line: number; column: number }, message: string): void {
    if (!this.startsWith(text)) this.fail(at, message)
    for (let n = 0; n < text.length; n++) this.bump()
  }

  private parseContent(opts: ParseFrame): AstNode[] {
    const nodes: AstNode[] = []
    while (!this.eof()) {
      if (this.startsWith('</')) {
        if (!opts.endTag) this.fail(this.pos(), 'This closing tag does not match an open tag.')
        const at = this.pos()
        const name = this.readEndTag()
        if (name !== opts.endTag) this.fail(at, `The closing tag </${clipToken(name)}> does not match <${opts.endTag}>.`)
        return nodes
      }
      if (this.startsWith('<')) {
        nodes.push(this.parseElement(opts.inSvg))
        continue
      }
      if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
      if (this.startsWith('{{')) {
        const found = this.parseMustache(opts)
        if (found === 'closed') return nodes
        nodes.push(found)
        continue
      }
      nodes.push({ kind: 'text', text: this.readRawText() })
    }
    if (opts.endTag) this.fail(this.pos(), `Close the <${opts.endTag}> tag.`)
    if (opts.section) this.fail(this.pos(), `Close the {{${opts.sectionSigil ?? '#'}${clipToken(opts.section)}}} section.`)
    return nodes
  }

  private readRawText(): string {
    const start = this.i
    while (!this.eof() && !this.startsWith('<') && !this.startsWith('{{')) this.bump()
    if (this.i === start) this.fail(this.pos(), 'This template stopped in an unexpected place.')
    return this.source.slice(start, this.i)
  }

  /** Returns the section-close sentinel when the matching end tag is consumed. */
  private parseMustache(opts: ParseFrame): AstNode | 'closed' {
    const at = this.pos()
    this.expect('{{', at, 'Close the {{ field.')
    this.skipSpace()
    const sigil = this.peek()
    if (sigil === '!') {
      this.bump()
      this.readComment(at)
      return { kind: 'text', text: '' }
    }
    if (sigil === '#' || sigil === '^' || sigil === '/') {
      const kind = this.bump() as '#' | '^' | '/'
      this.skipSpace()
      const name = this.readSectionName(at)
      this.skipSpace()
      this.expect('}}', at, `Close the {{${kind}${clipToken(name)}}} section.`)
      if (kind === '/') {
        if (opts.section !== name) this.fail(at, this.sectionCloseMessage(opts, name))
        return 'closed'
      }
      const children = this.parseContent({
        endTag: null,
        section: name,
        sectionSigil: kind,
        inSvg: opts.inSvg,
      })
      return { kind: 'section', name, inverse: kind === '^', children, line: at.line, column: at.column }
    }
    const expr = this.parseExpr(at)
    return { kind: 'mustache', expr, line: at.line, column: at.column }
  }

  private sectionCloseMessage(opts: ParseFrame, name: string): string {
    const open = opts.section ? `{{${opts.sectionSigil ?? '#'}${clipToken(opts.section)}}}` : 'an open section'
    return `The closing tag {{/${clipToken(name)}}} does not match ${open}.`
  }

  private readComment(at: { line: number; column: number }): void {
    while (!this.eof()) {
      if (this.startsWith('}}')) {
        this.bump()
        this.bump()
        return
      }
      this.bump()
    }
    this.fail(at, 'Close the comment.')
  }

  private parseExpr(at: { line: number; column: number }): Expr {
    const name = this.readToken(at)
    this.skipSpace()
    if (name.includes('-') || (HELPERS.has(name) && this.startsArg())) {
      if (!HELPERS.has(name)) this.fail(at, 'This helper is not valid.')
      const args: Arg[] = []
      while (!this.startsWith('}}')) {
        if (this.eof()) this.fail(at, 'Close the {{ field.')
        this.skipSpace()
        if (this.startsWith('}}')) break
        args.push(this.readArg(at))
        this.skipSpace()
      }
      this.expect('}}', at, 'Close the {{ field.')
      return { kind: 'helper', name, args }
    }
    const parts = [name]
    while (this.peek() === '.') {
      this.bump()
      parts.push(this.readIdent(at))
    }
    this.skipSpace()
    this.expect('}}', at, 'Close the {{ field.')
    return { kind: 'path', path: parts.join('.') }
  }

  private startsArg(): boolean {
    const ch = this.peek()
    return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_' || (ch >= '0' && ch <= '9')
  }

  private readArg(at: { line: number; column: number }): Arg {
    const ch = this.peek()
    if (ch >= '0' && ch <= '9') {
      const start = this.i
      while (!this.eof() && this.peek() >= '0' && this.peek() <= '9') this.bump()
      const text = this.source.slice(start, this.i)
      if (text.length > 1 && text.startsWith('0')) this.fail(at, 'This helper is not valid.')
      const value = Number(text)
      if (!Number.isSafeInteger(value)) this.fail(at, 'This helper is not valid.')
      return { kind: 'int', value }
    }
    const token = this.readToken(at)
    if (token.includes('-')) this.fail(at, 'This helper is not valid.')
    const parts = [token]
    while (this.peek() === '.') {
      this.bump()
      parts.push(this.readIdent(at))
    }
    return { kind: 'path', path: parts.join('.') }
  }

  private readToken(at: { line: number; column: number }): string {
    const ch = this.peek()
    if (!this.isIdentStart(ch)) this.fail(at, 'This field name is not valid.')
    const start = this.i
    this.bump()
    while (!this.eof()) {
      const next = this.peek()
      if (!this.isIdentPart(next) && next !== '-') break
      this.bump()
    }
    return this.source.slice(start, this.i)
  }

  private readIdent(at: { line: number; column: number }): string {
    const token = this.readToken(at)
    if (token.includes('-')) this.fail(at, 'A field name cannot contain a hyphen.')
    return token
  }

  /** Section names are one field. A chrome template may walk `menus.primary`. */
  private readSectionName(at: { line: number; column: number }): string {
    const first = this.readIdent(at)
    if (this.surface !== 'chrome') return first
    const parts = [first]
    while (this.peek() === '.') {
      this.bump()
      parts.push(this.readIdent(at))
    }
    return parts.join('.')
  }

  private isIdentStart(ch: string): boolean {
    return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_'
  }

  private isIdentPart(ch: string): boolean {
    return this.isIdentStart(ch) || (ch >= '0' && ch <= '9')
  }

  private parseElement(inSvg: boolean): AstNode {
    const at = this.pos()
    this.bump()
    if (this.peek() === '/' || this.peek() === '!' || this.peek() === '?') this.fail(at, `The tag "${clipToken(this.peekSnippet())}" is not allowed.`)
    const raw = this.readTagName(at)
    const parsed = this.parseAttrs(at, raw)
    let selfClose = false
    this.skipSpace()
    if (this.peek() === '/') {
      selfClose = true
      this.bump()
    }
    this.skipSpace()
    if (this.peek() !== '>') this.fail(at, `Close the <${clipToken(raw)}> tag.`)
    this.bump()
    const tag = canonicalTag(raw, inSvg, this.surface)
    if (!tag) this.fail(at, `The tag "${clipToken(raw)}" is not allowed.`)
    const childSvg = inSvg || tag === 'svg'
    const frame: ParseFrame = { endTag: tag, section: null, sectionSigil: null, inSvg: childSvg }
    const children = selfClose || VOID_TAGS.has(tag) ? [] : this.parseContent(frame)
    return { kind: 'element', tag, attrs: parsed.attrs, condAttrs: parsed.condAttrs, children }
  }

  private readTagName(at: { line: number; column: number }): string {
    if (!this.isIdentStart(this.peek())) this.fail(at, `The tag "${clipToken(this.peekSnippet())}" is not allowed.`)
    const start = this.i
    this.bump()
    while (this.isIdentPart(this.peek())) this.bump()
    return this.source.slice(start, this.i)
  }

  private readEndTag(): string {
    const at = this.pos()
    this.expect('</', at, 'Close the tag.')
    this.skipSpace()
    const name = this.readTagName(at)
    this.skipSpace()
    if (this.peek() !== '>') this.fail(at, `Close the </${clipToken(name)}> tag.`)
    this.bump()
    return canonicalTag(name, true, this.surface) ?? canonicalTag(name, false, this.surface) ?? name.toLowerCase()
  }

  private parseAttrs(at: { line: number; column: number }, tagName: string): { attrs: Attr[]; condAttrs: CondAttrs[] } {
    const attrs: Attr[] = []
    const condAttrs: CondAttrs[] = []
    const seen = new Set<string>()
    while (!this.eof()) {
      this.skipSpace()
      const ch = this.peek()
      if (ch === '>' || ch === '/' || ch === '') break
      if (this.startsWith('{{')) {
        condAttrs.push(this.parseCondAttrs(tagName, seen))
        continue
      }
      const attr = this.parseOneAttr(tagName)
      this.noteAttr(seen, attr)
      attrs.push(attr)
    }
    if (this.eof()) this.fail(at, `Close the <${clipToken(tagName)}> tag.`)
    return { attrs, condAttrs }
  }

  private parseCondAttrs(tagName: string, seen: Set<string>): CondAttrs {
    const start = this.pos()
    this.expect('{{', start, 'A conditional attribute looks like {{#field}} name="value" {{/field}}.')
    const sigil = this.bump()
    if (sigil !== '#' && sigil !== '^') this.fail(start, 'A conditional attribute looks like {{#field}} name="value" {{/field}}.')
    this.skipSpace()
    const name = this.readSectionName(start)
    this.skipSpace()
    const open = `{{${sigil}${clipToken(name)}}}`
    this.expect('}}', start, `Close the ${open} attribute section.`)
    const attrs = this.readCondAttrBody(start, tagName, open, name, sigil, seen)
    return { path: name, inverse: sigil === '^', attrs, line: start.line, column: start.column }
  }

  private readCondAttrBody(start: { line: number; column: number }, tagName: string, open: string, name: string, sigil: string, seen: Set<string>): Attr[] {
    const attrs: Attr[] = []
    while (!this.eof()) {
      this.skipSpace()
      if (this.startsWith('{{/')) {
        this.closeCondAttrs(start, open, name, sigil)
        if (attrs.length === 0) this.fail(start, `Add an attribute inside ${open}.`)
        return attrs
      }
      if (this.startsWith('{{') || this.peek() === '<' || this.peek() === '>' || this.peek() === '/') {
        this.fail(start, this.startsWith('{{') ? 'A conditional attribute cannot contain another section.' : `Close the ${open} attribute section.`)
      }
      const attr = this.parseOneAttr(tagName)
      this.noteAttr(seen, attr)
      attrs.push(attr)
    }
    this.fail(start, `Close the ${open} attribute section.`)
  }

  private closeCondAttrs(start: { line: number; column: number }, open: string, name: string, sigil: string): void {
    this.expect('{{/', start, `Close the ${open} attribute section.`)
    this.skipSpace()
    const close = this.readSectionName(start)
    this.skipSpace()
    this.expect('}}', start, `Close the ${open} attribute section.`)
    if (close !== name) this.fail(start, `Close the {{${sigil}${clipToken(name)}}} attribute section.`)
  }

  private parseOneAttr(tagName: string): Attr {
    const attrAt = this.pos()
    const rawName = this.readAttrName(attrAt, tagName)
    this.skipSpace()
    if (this.peek() !== '=') this.fail(attrAt, `Quote the value of ${clipToken(rawName)}.`)
    this.bump()
    this.skipSpace()
    const value = this.readAttrValue(attrAt, rawName)
    return { name: rawName, value, line: attrAt.line, column: attrAt.column }
  }

  private noteAttr(seen: Set<string>, attr: Attr): void {
    const key = attr.name.toLowerCase()
    if (seen.has(key)) this.fail({ line: attr.line, column: attr.column }, `The attribute "${clipToken(attr.name)}" is repeated.`)
    seen.add(key)
  }

  private readAttrName(at: { line: number; column: number }, tagName: string): string {
    const ch = this.peek()
    if (!this.isIdentStart(ch)) this.fail(at, `The attribute "${clipToken(this.peekSnippet())}" is not allowed on ${clipToken(tagName)}.`)
    const start = this.i
    this.bump()
    while (!this.eof()) {
      const next = this.peek()
      if (!this.isIdentPart(next) && next !== '-' && next !== ':' && next !== '.') break
      this.bump()
    }
    return this.source.slice(start, this.i)
  }

  private readAttrValue(at: { line: number; column: number }, attrName: string): AttrValue {
    const quote = this.peek()
    if (quote !== '"' && quote !== "'") this.fail(at, `Quote the value of ${clipToken(attrName)}.`)
    this.bump()
    const prefixed = this.readPrefixedHref(at, quote, attrName)
    if (prefixed) return prefixed
    if (attrName.toLowerCase() === 'class') return this.readClassValue(at, quote)
    this.skipSpace()
    if (this.startsWith('{{')) return this.readWholeExpr(at, quote, attrName)
    return this.readLiteralAttr(at, quote, attrName)
  }

  /** `{{#` and `{{^` open a class section. A bare `{{field}}` stays a whole expression and is refused later. */
  private readClassValue(at: { line: number; column: number }, quote: string): AttrValue {
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    this.skipSpace()
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    if (this.startsWith('{{#') || this.startsWith('{{^')) return this.readClassAttr(at, quote)
    if (this.startsWith('{{')) return this.readWholeExpr(at, quote, 'class')
    return this.readClassAttr(at, quote)
  }

  private readPrefixedHref(at: { line: number; column: number }, quote: string, attrName: string): PrefixedHref | null {
    if (this.surface !== 'chrome' || attrName.toLowerCase() !== 'href') return null
    const scheme = this.startsWith('mailto:{{') ? 'mailto' : this.startsWith('tel:{{') ? 'tel' : null
    if (!scheme) return null
    for (let n = 0; n < scheme.length + 1; n++) this.bump()
    const exprAt = this.pos()
    this.expect('{{', exprAt, 'Only a whole {{field}} or mailto:{{field}} / tel:{{field}} is allowed in href.')
    const expr = this.parseExpr(exprAt)
    if (expr.kind !== 'path') this.fail(exprAt, `Only a field is allowed after ${scheme}:.`)
    if (this.peek() !== quote) this.fail(at, 'Only a whole {{field}} or mailto:{{field}} / tel:{{field}} is allowed in href.')
    this.bump()
    return { kind: 'prefixed-href', scheme, path: expr.path }
  }

  private readWholeExpr(at: { line: number; column: number }, quote: string, attrName: string): Expr {
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    const exprAt = this.pos()
    this.expect('{{', exprAt, this.mustacheInAttr(attrName))
    const expr = this.parseExpr(exprAt)
    this.skipSpace()
    if (this.peek() !== quote) this.fail(at, this.mustacheInAttr(attrName))
    this.bump()
    return expr
  }

  private readLiteralAttr(at: { line: number; column: number }, quote: string, attrName: string): string {
    let value = ''
    while (!this.eof() && this.peek() !== quote) {
      if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
      if (this.startsWith('{{')) this.fail(this.pos(), this.mustacheInAttr(attrName))
      value += this.bump()
      if (value.length > 4000) this.fail(at, `The value of ${clipToken(attrName)} is too long.`)
    }
    if (this.peek() !== quote) this.fail(at, `Close the quote on ${clipToken(attrName)}.`)
    this.bump()
    return value
  }

  private mustacheInAttr(attrName: string): string {
    if (attrName.toLowerCase() === 'href') return 'Only a whole {{field}} or mailto:{{field}} / tel:{{field}} is allowed in href.'
    return `Only a whole {{field}} is allowed in ${clipToken(attrName)}.`
  }

  /**
   * Class tokens separated by one space. A token glued to `{{path}}` is a binding.
   * `{{#field}} token {{/field}}` adds tokens when the field is present. A leading space
   * inside that section keeps the token off the class before it.
   * A value that is only `{{path}}` never reaches here.
   */
  private readClassAttr(at: { line: number; column: number }, quote: string): AttrValue {
    if (this.peek() === quote) {
      this.bump()
      return ''
    }
    const pieces: ClassPiece[] = []
    let raw = 0
    let count = 0
    let needsGap = false
    let previous = ''
    while (!this.eof() && this.peek() !== quote) {
      const glued = this.prepareClassPiece(at, quote, needsGap, previous)
      const item = this.readClassItem(at, quote, glued)
      raw += item.raw
      count += item.count
      if (raw > 4000) this.fail(at, 'The value of class is too long.')
      if (count > CLASS_PIECE_MAX) this.fail(at, 'A class can have at most 12 tokens.')
      pieces.push(item.piece)
      previous = item.piece.kind === 'text' ? item.piece.text : item.piece.kind === 'bind' ? item.piece.prefix : ''
      needsGap = true
    }
    if (this.peek() !== quote) this.fail(at, 'Close the quote on class.')
    this.bump()
    if (pieces.length === 0) return ''
    if (pieces.some((piece) => piece.kind !== 'text')) return { kind: 'class-bind', pieces }
    return pieces.map((piece) => (piece.kind === 'text' ? piece.text : '')).join(' ')
  }

  /** True when a section follows a token with no space, so its body must start with one. */
  private prepareClassPiece(at: { line: number; column: number }, quote: string, needsGap: boolean, previous: string): boolean {
    if (!needsGap) return false
    const ch = this.peek()
    if (ch === '\t' || ch === '\n' || ch === '\r') this.fail(at, 'Separate class tokens with a single space.')
    if (ch === ' ') {
      this.readClassGap(at, quote)
      return false
    }
    if (this.startsWith('{{#') || this.startsWith('{{^')) return true
    if (this.startsWith('{{')) this.fail(at, 'A class binding needs a prefix, as in tone-{{field}}.')
    if (this.isClassChar(ch)) this.fail(at, 'Separate class tokens with a single space.')
    this.fail(at, `The class "${clipToken(previous + this.peekSnippet())}" is not valid. Use letters, numbers, _, : or -.`)
  }

  private readClassItem(at: { line: number; column: number }, quote: string, glued: boolean): { piece: ClassPiece; raw: number; count: number } {
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    if (this.startsWith('{{#') || this.startsWith('{{^')) return this.readClassSection(at, quote, glued)
    if (this.startsWith('{{/')) this.fail(at, 'This class section is not open.')
    if (this.startsWith('{{')) this.fail(at, 'A class binding needs a prefix, as in tone-{{field}}.')
    const token = this.readClassToken()
    if (!token) this.failBadClass(at)
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    if (this.startsWith('{{#') || this.startsWith('{{^') || this.startsWith('{{/')) {
      return { piece: { kind: 'text', text: token }, raw: token.length, count: 1 }
    }
    if (!this.startsWith('{{')) return { piece: { kind: 'text', text: token }, raw: token.length, count: 1 }
    const piece = this.readClassBinding(at, token)
    return { piece, raw: token.length + piece.path.length + 4, count: 1 }
  }

  private readClassSection(at: { line: number; column: number }, quote: string, glued: boolean): { piece: ClassPiece; raw: number; count: number } {
    const openAt = this.pos()
    this.expect('{{', openAt, 'A class section looks like {{#field}} token {{/field}}.')
    const sigil = this.bump()
    if (sigil !== '#' && sigil !== '^') this.fail(openAt, 'A class section looks like {{#field}} token {{/field}}.')
    this.skipSpace()
    const name = this.readSectionName(openAt)
    this.skipSpace()
    const open = `{{${sigil}${clipToken(name)}}}`
    this.expect('}}', openAt, `Close the ${open} class section.`)
    this.readClassSectionLead(openAt, glued)
    const tokens = this.readClassSectionTokens(openAt, quote, open)
    this.closeClassSection(openAt, name, sigil, open)
    return { piece: { kind: 'when', path: name, inverse: sigil === '^', tokens }, raw: tokens.join(' ').length, count: tokens.length }
  }

  private readClassSectionLead(at: { line: number; column: number }, glued: boolean): void {
    if (glued) {
      if (this.peek() !== ' ') this.fail(at, 'Separate class tokens with a single space.')
      this.bump()
      if (this.isClassBreak(this.peek())) this.fail(at, 'Separate class tokens with a single space.')
      return
    }
    if (this.peek() !== ' ') return
    this.bump()
    if (this.isClassBreak(this.peek())) this.fail(at, 'Separate class tokens with a single space.')
  }

  private readClassSectionTokens(at: { line: number; column: number }, quote: string, open: string): string[] {
    const tokens: string[] = []
    if (this.startsWith('{{/')) this.fail(at, `Add a class token inside ${open}.`)
    while (!this.startsWith('{{/')) {
      if (this.eof() || this.peek() === quote) this.fail(at, `Close the ${open} class section.`)
      if (tokens.length > 0) this.readInsideClassGap(at, quote)
      if (this.startsWith('{{')) this.fail(at, 'A class section cannot contain another section.')
      const token = this.readClassToken()
      if (!token) this.failBadClass(at)
      tokens.push(token)
      if (tokens.length > CLASS_PIECE_MAX) this.fail(at, 'A class can have at most 12 tokens.')
    }
    return tokens
  }

  private readInsideClassGap(at: { line: number; column: number }, quote: string): void {
    if (this.peek() !== ' ') this.fail(at, 'Separate class tokens with a single space.')
    this.bump()
    if (this.startsWith('{{/')) this.fail(at, 'Separate class tokens with a single space.')
    const next = this.peek()
    if (next === ' ' || next === quote || next === '\t' || next === '\n' || next === '\r') this.fail(at, 'Separate class tokens with a single space.')
  }

  private closeClassSection(at: { line: number; column: number }, name: string, sigil: string, open: string): void {
    this.expect('{{/', at, `Close the ${open} class section.`)
    this.skipSpace()
    const close = this.readSectionName(at)
    this.skipSpace()
    this.expect('}}', at, `Close the ${open} class section.`)
    if (close !== name) this.fail(at, `Close the {{${sigil}${clipToken(name)}}} class section.`)
  }

  private readClassGap(at: { line: number; column: number }, quote: string): number {
    if (this.peek() !== ' ') this.fail(at, 'Separate class tokens with a single space.')
    this.bump()
    const next = this.peek()
    if (next === ' ' || next === quote || next === '\t' || next === '\n' || next === '\r') this.fail(at, 'Separate class tokens with a single space.')
    return 1
  }

  private readClassBinding(at: { line: number; column: number }, token: string): Extract<ClassPiece, { kind: 'bind' }> {
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    const exprAt = this.pos()
    this.expect('{{', exprAt, 'A class binding needs a prefix, as in tone-{{field}}.')
    const expr = this.parseExpr(exprAt)
    if (expr.kind !== 'path') this.fail(exprAt, 'A class binding has to be a field, as in tone-{{field}}.')
    return { kind: 'bind', prefix: token, path: expr.path }
  }

  private readClassToken(): string {
    const start = this.i
    while (!this.eof()) {
      const ch = this.peek()
      const ok = (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch === '_' || ch === ':' || ch === '-'
      if (!ok) break
      this.bump()
    }
    const token = this.source.slice(start, this.i)
    if (CLASS_ID.test(token)) return token
    this.i = start
    this.column -= token.length
    return ''
  }

  private failBadClass(at: { line: number; column: number }): never {
    this.fail(at, `The class "${clipToken(this.peekSnippet())}" is not valid. Use letters, numbers, _, : or -.`)
  }

  private peekSnippet(): string {
    const start = this.i
    let end = start
    const limit = Math.min(this.source.length, start + TOKEN_CLIP)
    while (end < limit) {
      const ch = this.source[end] ?? ''
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '"' || ch === "'") break
      end += 1
    }
    return this.source.slice(start, end)
  }

  private isClassBreak(ch: string): boolean {
    return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '"' || ch === "'" || ch === ''
  }

  private isClassChar(ch: string): boolean {
    return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch === '_' || ch === ':' || ch === '-'
  }
}

interface Kinds {
  fields: CompiledField[]
  computed: ComputedField[]
  settings: TemplateSetting[]
}

function kindOf(path: string, scope: ScopeFields, kinds: Kinds): ValueKind | null {
  const parts = path.split('.')
  const head = parts[0]
  if (!head) return null
  if (scope.item) {
    const item = scope.item.find((field) => field.name === head)
    if (item) return walkField(item, parts.slice(1))
  }
  const prop = kinds.fields.find((field) => field.name === head)
  if (prop) return walkField(prop, parts.slice(1))
  const computed = kinds.computed.find((field) => field.name === head)
  if (computed) {
    if (computed.op === 'match-fill') {
      if (parts.length === 1) return 'fill'
      if (parts.length === 2 && FILL_KEYS.has(parts[1] ?? '')) return 'number'
      return null
    }
    if (parts.length !== 1) return null
    return computed.op === 'money' ? 'string' : 'number'
  }
  const setting = kinds.settings.find((field) => field.name === head)
  if (setting) return walkField(setting, parts.slice(1))
  return null
}

function walkField(field: CompiledField, rest: string[]): ValueKind | null {
  return descend(field, rest)?.type ?? null
}

function isAmountKind(kind: ValueKind | null): boolean {
  return kind === 'string' || kind === 'number'
}

function isNumberKind(kind: ValueKind | null): boolean {
  return kind === 'number'
}

function isTextKind(kind: ValueKind | null): boolean {
  return kind === 'string' || kind === 'number' || kind === 'boolean' || kind === 'enum'
}

function checkExpr(expr: Expr, at: { line: number; column: number }, scope: ScopeFields, kinds: Kinds, where: 'text' | 'number' | 'element'): void {
  if (expr.kind === 'path') {
    const kind = kindOf(expr.path, scope, kinds)
    if (!kind) throw new TemplateRejected(at.line, at.column, 'This field is not on the block.')
    if (where === 'text' && !isTextKind(kind)) throw new TemplateRejected(at.line, at.column, 'This value cannot be shown as text.')
    if (where === 'number' && !isNumberKind(kind)) throw new TemplateRejected(at.line, at.column, 'This value must be a number.')
    if (where === 'element') throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    return
  }
  checkHelper(expr, at, scope, kinds, where)
}

function checkHelper(expr: Extract<Expr, { kind: 'helper' }>, at: { line: number; column: number }, scope: ScopeFields, kinds: Kinds, where: 'text' | 'number' | 'element'): void {
  const pathArg = (arg: Arg | undefined, expected: ValueKind | ((kind: ValueKind | null) => boolean)): void => {
    if (!arg || arg.kind !== 'path') throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    const kind = kindOf(arg.path, scope, kinds)
    const ok = typeof expected === 'function' ? expected(kind) : kind === expected
    if (!ok) throw new TemplateRejected(at.line, at.column, 'This field is not on the block.')
  }
  if (expr.name === 'money') {
    if (where === 'number' || where === 'element') throw new TemplateRejected(at.line, at.column, 'This value must be a number.')
    if (expr.args.length < 1 || expr.args.length > 2) throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    pathArg(expr.args[0], isAmountKind)
    if (expr.args[1]) pathArg(expr.args[1], (kind) => kind === 'string' || kind === 'enum')
    return
  }
  if (expr.name === 'percent') {
    if (where === 'element') throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    if (expr.args.length !== 2) throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    for (const arg of expr.args) {
      if (arg.kind === 'int') continue
      pathArg(arg, isAmountKind)
    }
    return
  }
  if (expr.name === 'svg-scale') {
    if (where === 'element') throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    if (expr.args.length !== 3 || expr.args[2]?.kind !== 'int') throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    const max = expr.args[2].value
    if (max < 1 || max > 2000) throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
    pathArg(expr.args[0], isAmountKind)
    pathArg(expr.args[1], isAmountKind)
    return
  }
  if (ELEMENT_HELPERS.has(expr.name)) {
    checkElementHelper(expr, at, where, pathArg)
    return
  }
  throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
}

function checkElementHelper(
  expr: Extract<Expr, { kind: 'helper' }>,
  at: { line: number; column: number },
  where: 'text' | 'number' | 'element',
  pathArg: (arg: Arg | undefined, expected: ValueKind) => void,
): void {
  if (where !== 'element') throw new TemplateRejected(at.line, at.column, 'This value cannot be shown as text.')
  if (expr.args.length !== 1) throw new TemplateRejected(at.line, at.column, 'This helper is not valid.')
  const expected = expr.name === 'richtext' ? 'richtext' : expr.name === 'image' ? 'image' : 'link'
  pathArg(expr.args[0], expected)
}

function validate(nodes: AstNode[], scope: ScopeFields, kinds: Kinds, ids: Set<string>, listDepth: number, surface: TemplateSurface): void {
  for (const node of nodes) {
    if (node.kind === 'text') continue
    if (node.kind === 'mustache') {
      const where = node.expr.kind === 'helper' && ELEMENT_HELPERS.has(node.expr.name) ? 'element' : 'text'
      checkExpr(node.expr, node, scope, kinds, where)
      continue
    }
    if (node.kind === 'section') {
      const next = sectionFrame(node, scope, kinds, listDepth, surface)
      validate(node.children, next.scope, kinds, ids, next.depth, surface)
      continue
    }
    checkElement(node, scope, kinds, ids, listDepth, surface)
    validate(node.children, scope, kinds, ids, listDepth, surface)
  }
}

function sectionAllowed(kind: ValueKind | null, surface: TemplateSurface): boolean {
  return !!kind && (SECTION_KINDS.has(kind) || (surface === 'chrome' && kind === 'object'))
}

function listLimitMessage(surface: TemplateSurface): string {
  return surface === 'chrome' ? 'Lists can nest 3 levels in a header or footer template.' : 'A list cannot contain another list.'
}

function sectionFrame(node: Extract<AstNode, { kind: 'section' }>, scope: ScopeFields, kinds: Kinds, listDepth: number, surface: TemplateSurface): { scope: ScopeFields; depth: number } {
  const kind = kindOf(node.name, scope, kinds)
  if (!sectionAllowed(kind, surface)) throw new TemplateRejected(node.line, node.column, 'This field is not on the block.')
  // menus.extra → items → children is three levels. A section template still cannot nest lists.
  const maxList = surface === 'chrome' ? 2 : 0
  if (kind === 'list' && !node.inverse && listDepth > maxList) throw new TemplateRejected(node.line, node.column, listLimitMessage(surface))
  const next: ScopeFields = { item: scope.item, listName: scope.listName }
  if (node.inverse || kind !== 'list') return { scope: next, depth: listDepth }
  const field = listField(node.name, scope, kinds)
  next.item = field?.children ?? []
  next.listName = node.name
  return { scope: next, depth: listDepth + 1 }
}

/** A list section may be a dotted prop path, or a settings field. Class bindings stay on findCompiled. */
function listField(name: string, scope: ScopeFields, kinds: Kinds): CompiledField | null {
  const prop = findCompiled(name, scope, kinds)
  if (prop) return prop
  if (scope.item) return null
  const parts = name.split('.')
  const head = parts[0]
  if (!head) return null
  const setting = kinds.settings.find((field) => field.name === head)
  return setting ? descend(setting, parts.slice(1)) : null
}

function findCompiled(path: string, scope: ScopeFields, kinds: Kinds): CompiledField | null {
  const parts = path.split('.')
  const head = parts[0]
  if (!head) return null
  if (scope.item) {
    const item = scope.item.find((field) => field.name === head)
    if (item) return descend(item, parts.slice(1))
  }
  const prop = kinds.fields.find((field) => field.name === head)
  if (!prop) return null
  return descend(prop, parts.slice(1))
}

function descend(field: CompiledField, rest: string[]): CompiledField | null {
  if (rest.length === 0) return field
  if ((field.type !== 'object' && field.type !== 'list') || !field.children) return null
  const next = field.children.find((child) => child.name === rest[0])
  if (!next) return null
  return descend(next, rest.slice(1))
}

function checkElement(node: Extract<AstNode, { kind: 'element' }>, scope: ScopeFields, kinds: Kinds, ids: Set<string>, listDepth: number, surface: TemplateSurface): void {
  for (const attr of node.attrs) checkOneAttr(node.tag, attr, scope, kinds, ids, listDepth, surface)
  for (const group of node.condAttrs) checkCondGroup(node.tag, group, scope, kinds, ids, listDepth, surface)
}

function checkCondGroup(tag: string, group: CondAttrs, scope: ScopeFields, kinds: Kinds, ids: Set<string>, listDepth: number, surface: TemplateSurface): void {
  const kind = kindOf(group.path, scope, kinds)
  if (!sectionAllowed(kind, surface)) throw new TemplateRejected(group.line, group.column, 'This field is not on the block.')
  if (kind === 'list') throw new TemplateRejected(group.line, group.column, `The section ${clipToken(group.path)} is a list, so it cannot wrap attributes.`)
  const sigil = group.inverse ? '^' : '#'
  for (const attr of group.attrs) {
    if (attr.name.toLowerCase() === 'id') {
      throw new TemplateRejected(attr.line, attr.column, `The attribute "id" cannot sit inside {{${sigil}${clipToken(group.path)}}}.`)
    }
    checkOneAttr(tag, attr, scope, kinds, ids, listDepth, surface, group)
  }
}

function checkOneAttr(tag: string, attr: Attr, scope: ScopeFields, kinds: Kinds, ids: Set<string>, listDepth: number, surface: TemplateSurface, group?: CondAttrs): void {
  const canonical = canonicalAttr(tag, attr.name, surface)
  if (!canonical) rejectAttr(tag, attr, group)
  attr.name = canonical as string
  if (isClassBind(attr.value)) checkClassBind(attr, scope, kinds, surface)
  else if (typeof attr.value === 'string') checkLiteralAttr(tag, attr, ids, listDepth, surface)
  else checkAttrExpr(tag, attr, scope, kinds, surface)
}

function rejectAttr(tag: string, attr: Attr, group?: CondAttrs): never {
  const where = group ? ` inside {{${group.inverse ? '^' : '#'}${clipToken(group.path)}}}` : ''
  const lower = attr.name.toLowerCase()
  const why = lower.startsWith('on') ? ' Event handlers are not allowed.' : lower === 'style' ? ' Inline style is not allowed.' : ''
  throw new TemplateRejected(attr.line, attr.column, `The attribute "${clipToken(attr.name)}" is not allowed on ${tag}${where}.${why}`)
}

function checkClassBind(attr: Attr, scope: ScopeFields, kinds: Kinds, surface: TemplateSurface): void {
  if (!isClassBind(attr.value)) return
  for (const piece of attr.value.pieces) {
    if (piece.kind === 'text') checkClassToken(attr, piece.text)
    else if (piece.kind === 'when') checkClassWhen(attr, piece, scope, kinds, surface)
    else checkClassBinding(attr, piece, scope, kinds)
  }
}

function checkClassWhen(attr: Attr, piece: Extract<ClassPiece, { kind: 'when' }>, scope: ScopeFields, kinds: Kinds, surface: TemplateSurface): void {
  const kind = kindOf(piece.path, scope, kinds)
  if (!sectionAllowed(kind, surface)) throw new TemplateRejected(attr.line, attr.column, 'This field is not on the block.')
  if (kind === 'list') throw new TemplateRejected(attr.line, attr.column, `The section ${clipToken(piece.path)} is a list, so it cannot add classes.`)
  for (const token of piece.tokens) checkClassToken(attr, token)
}

function checkClassToken(attr: Attr, token: string): void {
  if (!CLASS_ID.test(token)) {
    throw new TemplateRejected(attr.line, attr.column, `The class "${clipToken(token)}" is not valid. Use letters, numbers, _, : or -.`)
  }
  const lower = token.toLowerCase()
  if (lower.includes('javascript:') || lower.includes('vbscript:')) {
    throw new TemplateRejected(attr.line, attr.column, 'Only a local reference is allowed here.')
  }
}

function checkClassBinding(attr: Attr, piece: Extract<ClassPiece, { kind: 'bind' }>, scope: ScopeFields, kinds: Kinds): void {
  const found = findCompiled(piece.path, scope, kinds)
  if (!found || found.type !== 'enum' || !found.options?.length) {
    if (!found && !kindOf(piece.path, scope, kinds)) throw new TemplateRejected(attr.line, attr.column, 'This field is not on the block.')
    throw new TemplateRejected(attr.line, attr.column, `The field ${piece.path} is not a choice.`)
  }
  for (const option of found.options) {
    if (!CLASS_ID.test(option)) {
      throw new TemplateRejected(attr.line, attr.column, `The choice "${option}" on ${piece.path} is not a valid class.`)
    }
    const combined = `${piece.prefix}${option}`.toLowerCase()
    if (combined.includes('javascript:') || combined.includes('vbscript:')) {
      throw new TemplateRejected(attr.line, attr.column, 'Only a local reference is allowed here.')
    }
  }
}

function checkChromeLiteral(attr: Attr, value: string): void {
  if (attr.name === 'href' && !isSafeHref(value)) throw new TemplateRejected(attr.line, attr.column, 'This address is not allowed.')
  if (attr.name === 'target' && value !== '_blank') throw new TemplateRejected(attr.line, attr.column, 'This target is not allowed.')
  if (attr.name === 'type' && value !== 'button') throw new TemplateRejected(attr.line, attr.column, 'This button type is not allowed.')
  if (attr.name === 'rel') {
    const tokens = value.split(' ')
    if (!tokens.length || tokens.some((token) => token === '' || !SAFE_REL.has(token))) {
      throw new TemplateRejected(attr.line, attr.column, 'This rel is not allowed.')
    }
  }
}

function textAttr(name: string): boolean {
  return name === 'href' || name.startsWith('aria-') || name.startsWith('data-')
}

function checkLiteralAttr(tag: string, attr: Attr, ids: Set<string>, _listDepth: number, surface: TemplateSurface = 'section'): void {
  const value = attr.value
  if (typeof value !== 'string') return
  const lower = value.toLowerCase()
  if (lower.includes('javascript:') || lower.includes('vbscript:')) {
    throw new TemplateRejected(attr.line, attr.column, 'Only a local reference is allowed here.')
  }
  if (attr.name === 'class') checkClassLiteral(attr, value)
  if (attr.name === 'id' && !CLASS_ID.test(value)) {
    throw new TemplateRejected(attr.line, attr.column, `The id "${clipToken(value)}" is not valid. Use letters, numbers, _, : or -.`)
  }
  if (attr.name === 'name' && !CLASS_ID.test(value)) throw new TemplateRejected(attr.line, attr.column, 'This name is not valid.')
  if (surface === 'chrome') checkChromeLiteral(attr, value)
  if (!lower.includes('url(')) {
    if ((tag === 'progress' && (attr.name === 'max' || attr.name === 'value')) && !NUMERIC_LITERAL.test(value)) {
      throw new TemplateRejected(attr.line, attr.column, 'This value must be a number.')
    }
    return
  }
  const match = LOCAL_URL.exec(value)
  if (!match || !ids.has(match[1] ?? '')) throw new TemplateRejected(attr.line, attr.column, 'Only a local reference is allowed here.')
}

function checkClassLiteral(attr: Attr, value: string): void {
  const tokens = value === '' ? [''] : value.split(' ')
  if (tokens.length > CLASS_PIECE_MAX) throw new TemplateRejected(attr.line, attr.column, 'A class can have at most 12 tokens.')
  for (const token of tokens) checkClassToken(attr, token)
}

function kindLabel(kind: ValueKind): string {
  if (kind === 'string') return 'text'
  if (kind === 'boolean') return 'a yes/no field'
  if (kind === 'enum') return 'a choice'
  if (kind === 'number') return 'a number'
  if (kind === 'list') return 'a list'
  if (kind === 'object') return 'a group'
  if (kind === 'image') return 'an image'
  if (kind === 'link') return 'a link'
  if (kind === 'richtext') return 'rich text'
  return 'a match-fill result'
}

function checkPrefixedHref(attr: Attr, scope: ScopeFields, kinds: Kinds, surface: TemplateSurface): void {
  if (!isPrefixedHref(attr.value)) return
  const { scheme, path } = attr.value
  if (surface !== 'chrome' || attr.name !== 'href') {
    throw new TemplateRejected(attr.line, attr.column, 'A mailto: or tel: prefix is only allowed on href in a header or footer template.')
  }
  const kind = kindOf(path, scope, kinds)
  if (!kind) throw new TemplateRejected(attr.line, attr.column, 'This field is not on the block.')
  if (kind !== 'string') {
    throw new TemplateRejected(attr.line, attr.column, `The field ${clipToken(path)} is ${kindLabel(kind)}, not text. A ${scheme}: link needs a text field.`)
  }
}

function checkChromeExpr(attr: Attr, scope: ScopeFields, kinds: Kinds, surface: TemplateSurface): boolean {
  if (surface !== 'chrome') return false
  if (attr.name === 'target' || attr.name === 'rel' || attr.name === 'type' || attr.name === 'name') {
    throw new TemplateRejected(attr.line, attr.column, 'This value must be written out.')
  }
  if (!textAttr(attr.name)) return false
  if (typeof attr.value === 'string' || isClassBind(attr.value) || attr.value.kind !== 'path') {
    throw new TemplateRejected(attr.line, attr.column, 'This value must be written out.')
  }
  const kind = kindOf(attr.value.path, scope, kinds)
  const hrefOk = attr.name === 'href' && kind === 'string'
  const textOk = attr.name !== 'href' && isTextKind(kind)
  if (!hrefOk && !textOk) throw new TemplateRejected(attr.line, attr.column, 'This value cannot be shown as text.')
  return true
}

function bareClassMessage(value: Expr): string {
  if (value.kind === 'path') return `A class cannot be only {{${clipToken(value.path)}}}. Use a prefix, as in tone-{{${clipToken(value.path)}}}.`
  return 'A class cannot be only a field. Use a prefix, as in tone-{{field}}.'
}

function checkAttrExpr(tag: string, attr: Attr, scope: ScopeFields, kinds: Kinds, surface: TemplateSurface = 'section'): void {
  if (typeof attr.value === 'string') return
  if (isPrefixedHref(attr.value)) {
    checkPrefixedHref(attr, scope, kinds, surface)
    return
  }
  if (isClassBind(attr.value)) throw new TemplateRejected(attr.line, attr.column, 'The class is not valid. Use letters, numbers, _, : or -.')
  if (attr.name === 'class') throw new TemplateRejected(attr.line, attr.column, bareClassMessage(attr.value))
  if (attr.name === 'id') throw new TemplateRejected(attr.line, attr.column, 'An id cannot be a field.')
  if (attr.name === 'clip-path') throw new TemplateRejected(attr.line, attr.column, 'Only a local reference is allowed here.')
  if (checkChromeExpr(attr, scope, kinds, surface)) return
  if (attr.name === 'aria-label') {
    if (attr.value.kind !== 'path') throw new TemplateRejected(attr.line, attr.column, 'This value must be text.')
    const kind = kindOf(attr.value.path, scope, kinds)
    if (kind !== 'string') throw new TemplateRejected(attr.line, attr.column, 'This value must be text.')
    checkExpr(attr.value, attr, scope, kinds, 'text')
    return
  }
  if (!NUMERIC_ATTRS.has(attr.name)) throw new TemplateRejected(attr.line, attr.column, 'This value must be a number.')
  const where = attr.value.kind === 'helper' && NUMBER_HELPERS.has(attr.value.name) ? 'number' : 'number'
  checkExpr(attr.value, attr, scope, kinds, where)
  if (tag === 'progress' && attr.value.kind === 'path') {
    const kind = kindOf(attr.value.path, scope, kinds)
    if (kind !== 'number') throw new TemplateRejected(attr.line, attr.column, 'This value must be a number.')
  }
}

function singleRoot(nodes: AstNode[]): Extract<AstNode, { kind: 'element' }> {
  const meaningful = nodes.filter((node) => node.kind !== 'text' || node.text.trim() !== '')
  const only = meaningful.length === 1 ? meaningful[0] : undefined
  if (!only || only.kind !== 'element') throw new TemplateRejected(1, 1, 'Use one root element.')
  return only
}

interface RenderScope {
  item: Record<string, unknown> | null
  listName: string | null
}

function lookup(path: string, scope: RenderScope, data: TemplateData): unknown {
  const head = path.split('.')[0]
  if (!head) return undefined
  if (scope.item && Object.prototype.hasOwnProperty.call(scope.item, head)) return readPath(scope.item, path)
  if (Object.prototype.hasOwnProperty.call(data.props, head)) return readPath(data.props, path)
  if (Object.prototype.hasOwnProperty.call(data.computed, head)) return readPath(data.computed, path)
  if (Object.prototype.hasOwnProperty.call(data.settings, head)) return readPath(data.settings, path)
  return undefined
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return ''
}

function evalArg(arg: Arg, scope: RenderScope, data: TemplateData): unknown {
  if (arg.kind === 'int') return arg.value
  return lookup(arg.path, scope, data)
}

function slotFor(path: string, slots: Record<string, { width: number; height: number }> | undefined, listName: string | null): { width: number; height: number } {
  if (slots?.[path]) return slots[path]
  if (listName && slots?.[`${listName}.${path}`]) return slots[`${listName}.${path}`]!
  return { width: 960, height: 720 }
}

type Child = string | VNode | (string | VNode)[] | null

function evalExpr(expr: Expr, scope: RenderScope, data: TemplateData, hooks: TemplateHooks, slots: CompileTemplateInput['imageSlots']): Child {
  if (expr.kind === 'path') return textOf(lookup(expr.path, scope, data))
  if (expr.name === 'money') {
    const amount = evalArg(expr.args[0]!, scope, data)
    const currency = expr.args[1] ? evalArg(expr.args[1], scope, data) : data.props.currency
    return computeMoney(amount, currency)
  }
  if (expr.name === 'percent') return String(computePercent(evalArg(expr.args[0]!, scope, data), evalArg(expr.args[1]!, scope, data)))
  if (expr.name === 'svg-scale') {
    const max = expr.args[2]
    return String(computeSvgScale(evalArg(expr.args[0]!, scope, data), evalArg(expr.args[1]!, scope, data), max && max.kind === 'int' ? max.value : 0))
  }
  const arg = expr.args[0]
  if (!arg || arg.kind !== 'path') return null
  const value = lookup(arg.path, scope, data)
  if (expr.name === 'richtext') return hooks.richtext(value)
  if (expr.name === 'image') return hooks.image(value, slotFor(arg.path, slots, scope.listName))
  if (expr.name === 'link' || expr.name === 'textlink') return hooks.link(value, expr.name === 'textlink')
  return null
}

function pushChild(children: (string | VNode)[], child: Child): void {
  if (child === null || child === '') return
  if (Array.isArray(child)) {
    for (const item of child) if (item) children.push(item)
    return
  }
  children.push(child)
}

function sectionActive(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => !!item && typeof item === 'object' && !Array.isArray(item))
  if (value === true) return true
  if (typeof value === 'string' && value.length > 0) return true
  if (typeof value === 'number' && Number.isFinite(value)) return true
  if (!value || typeof value !== 'object') return false
  const record = value as { media?: unknown; label?: unknown; href?: unknown; type?: unknown; content?: unknown }
  if (typeof record.media === 'string' && record.media.length > 0) return true
  if (typeof record.label === 'string' && record.label.length > 0 && typeof record.href === 'string' && isSafeHref(record.href)) return true
  return record.type === 'doc' && Array.isArray(record.content) && record.content.length > 0
}

function objectPresent(value: unknown): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function renderNodes(nodes: AstNode[], scope: RenderScope, data: TemplateData, hooks: TemplateHooks, slots: CompileTemplateInput['imageSlots'], schema: ScopeFields, kinds: Kinds): (string | VNode)[] {
  const children: (string | VNode)[] = []
  for (const node of nodes) pushChild(children, renderNode(node, scope, data, hooks, slots, schema, kinds))
  return children
}

function renderSection(node: Extract<AstNode, { kind: 'section' }>, scope: RenderScope, data: TemplateData, hooks: TemplateHooks, slots: CompileTemplateInput['imageSlots'], schema: ScopeFields, kinds: Kinds): Child {
  const value = lookup(node.name, scope, data)
  const kind = kindOf(node.name, schema, kinds)
  const active = kind === 'object' ? objectPresent(value) : sectionActive(value)
  if (node.inverse) {
    if (active) return null
    return renderNodes(node.children, scope, data, hooks, slots, schema, kinds)
  }
  if (Array.isArray(value)) return renderList(node, value, data, hooks, slots, schema, kinds)
  if (!active) return null
  return renderNodes(node.children, scope, data, hooks, slots, schema, kinds)
}

function renderList(node: Extract<AstNode, { kind: 'section' }>, value: unknown[], data: TemplateData, hooks: TemplateHooks, slots: CompileTemplateInput['imageSlots'], schema: ScopeFields, kinds: Kinds): Child {
  const items = value.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
  if (!items.length) return null
  const field = findCompiled(node.name, schema, kinds)
  const nextSchema: ScopeFields = { item: field?.children ?? [], listName: node.name }
  return items.flatMap((item) => renderNodes(node.children, { item, listName: node.name }, data, hooks, slots, nextSchema, kinds))
}

function fieldActive(path: string, scope: RenderScope, data: TemplateData, schema: ScopeFields, kinds: Kinds): boolean {
  const value = lookup(path, scope, data)
  const kind = kindOf(path, schema, kinds)
  return kind === 'object' ? objectPresent(value) : sectionActive(value)
}

function whenOn(path: string, inverse: boolean, scope: RenderScope, data: TemplateData, schema: ScopeFields, kinds: Kinds): boolean {
  const active = fieldActive(path, scope, data, schema, kinds)
  return inverse ? !active : active
}

function classText(bind: ClassBind, scope: RenderScope, data: TemplateData, schema: ScopeFields, kinds: Kinds): string {
  const tokens: string[] = []
  for (const piece of bind.pieces) {
    if (piece.kind === 'text') tokens.push(piece.text)
    else if (piece.kind === 'bind') {
      const chosen = lookup(piece.path, scope, data)
      tokens.push(piece.prefix + (typeof chosen === 'string' ? chosen : ''))
    } else if (whenOn(piece.path, piece.inverse, scope, data, schema, kinds)) tokens.push(...piece.tokens)
  }
  return tokens.join(' ')
}

/** An email with one @, no breakout characters. ?, &, # and % are encoded so they cannot add headers. */
function sanitiseMailto(value: string): string | null {
  if (value.length < 3 || value.length > 254) return null
  if (/[\s\u0000-\u001f\u007f"'<>\\]/.test(value)) return null
  const at = value.indexOf('@')
  if (at <= 0 || at !== value.lastIndexOf('@') || at === value.length - 1) return null
  const encoded = value.replace(/%/g, '%25').replace(/\?/g, '%3F').replace(/#/g, '%23').replace(/&/g, '%26')
  const href = `mailto:${encoded}`
  return isSafeHref(href) ? href : null
}

/** Digits and + - . ( ). Spaces are dropped. Anything else, or no digit, leaves the link off. */
function sanitiseTel(value: string): string | null {
  if (value.length < 1 || value.length > 64) return null
  for (const ch of value) {
    const ok = (ch >= '0' && ch <= '9') || ch === '+' || ch === '-' || ch === '.' || ch === '(' || ch === ')' || ch === ' '
    if (!ok) return null
  }
  const compact = value.replace(/ /g, '')
  if (!/[0-9]/.test(compact)) return null
  const href = `tel:${compact}`
  return isSafeHref(href) ? href : null
}

function prefixedHref(value: PrefixedHref, scope: RenderScope, data: TemplateData): string | null {
  const raw = lookup(value.path, scope, data)
  if (typeof raw !== 'string') return null
  return value.scheme === 'mailto' ? sanitiseMailto(raw) : sanitiseTel(raw)
}

function writeAttr(props: Record<string, string | number>, attr: Attr, scope: RenderScope, data: TemplateData, hooks: TemplateHooks, slots: CompileTemplateInput['imageSlots'], schema: ScopeFields, kinds: Kinds): void {
  if (isClassBind(attr.value)) {
    props[attr.name] = classText(attr.value, scope, data, schema, kinds)
    return
  }
  if (isPrefixedHref(attr.value)) {
    const href = prefixedHref(attr.value, scope, data)
    if (href) props.href = href
    return
  }
  if (attr.name === 'href') {
    const raw = typeof attr.value === 'string' ? attr.value : textOf(evalExpr(attr.value, scope, data, hooks, slots))
    if (isSafeHref(raw)) props.href = raw
    return
  }
  if (typeof attr.value === 'string') {
    if (attr.name === 'id') props.id = pluginElementId(data.blockSlug, data.sectionId, attr.value)
    else {
      const match = LOCAL_URL.exec(attr.value)
      props[attr.name] = match?.[1] ? `url(#${pluginElementId(data.blockSlug, data.sectionId, match[1])})` : attr.value
    }
    return
  }
  const value = evalExpr(attr.value, scope, data, hooks, slots)
  props[attr.name] = typeof value === 'number' && Number.isFinite(value) ? value : textOf(value)
}

function renderNode(node: AstNode, scope: RenderScope, data: TemplateData, hooks: TemplateHooks, slots: CompileTemplateInput['imageSlots'], schema: ScopeFields, kinds: Kinds): Child {
  if (node.kind === 'text') return node.text
  if (node.kind === 'mustache') return evalExpr(node.expr, scope, data, hooks, slots)
  if (node.kind === 'section') return renderSection(node, scope, data, hooks, slots, schema, kinds)
  const props: Record<string, string | number> = {}
  for (const attr of node.attrs) writeAttr(props, attr, scope, data, hooks, slots, schema, kinds)
  for (const group of node.condAttrs) {
    if (!whenOn(group.path, group.inverse, scope, data, schema, kinds)) continue
    for (const attr of group.attrs) writeAttr(props, attr, scope, data, hooks, slots, schema, kinds)
  }
  const children = renderNodes(node.children, scope, data, hooks, slots, schema, kinds)
  return children.length ? h(node.tag, props, children) : h(node.tag, props)
}

const PRESENCE_KINDS = new Set<ValueKind>(['image', 'link', 'richtext', 'number'])

function classIsExtended(bind: ClassBind): boolean {
  let binds = 0
  for (const piece of bind.pieces) {
    if (piece.kind === 'when') continue
    if (piece.kind === 'bind') binds += 1
    else if (binds > 0) return true
  }
  return binds > 1
}

function walkSyntax(nodes: AstNode[], scope: ScopeFields, kinds: Kinds): boolean {
  for (const node of nodes) {
    if (node.kind === 'mustache') {
      if (node.expr.kind === 'helper' && node.expr.name === 'textlink') return true
      continue
    }
    if (node.kind === 'section') {
      const kind = kindOf(node.name, scope, kinds)
      if (kind && PRESENCE_KINDS.has(kind)) return true
      const next: ScopeFields = { item: scope.item, listName: scope.listName }
      if (!node.inverse && kind === 'list') {
        const field = listField(node.name, scope, kinds)
        next.item = field?.children ?? []
        next.listName = node.name
      }
      if (walkSyntax(node.children, next, kinds)) return true
      continue
    }
    if (node.kind === 'element') {
      for (const attr of node.attrs) {
        if (isClassBind(attr.value) && classIsExtended(attr.value)) return true
      }
      if (walkSyntax(node.children, scope, kinds)) return true
    }
  }
  return false
}

/** True when the template uses syntax introduced after core 0.3.0. A parse error is not that syntax. */
export function templateRequiresCurrentSyntax(source: string, input: CompileTemplateInput = { fields: [], computed: [] }): boolean {
  try {
    const kinds: Kinds = { fields: input.fields, computed: input.computed, settings: input.settings ?? [] }
    return walkSyntax(new Parser(source, input.surface ?? 'section').parse(), { item: null, listName: null }, kinds)
  } catch {
    return false
  }
}

/** True when the template uses syntax added after core 0.4.0. A parse error is not that syntax. */
export function templateRequiresGapSyntax(source: string, input: CompileTemplateInput = { fields: [], computed: [] }): boolean {
  try {
    const kinds: Kinds = { fields: input.fields, computed: input.computed, settings: input.settings ?? [] }
    return walkGapSyntax(new Parser(source, input.surface ?? 'section').parse(), { item: null, listName: null }, kinds, 0)
  } catch {
    return false
  }
}

function walkGapSyntax(nodes: AstNode[], scope: ScopeFields, kinds: Kinds, listDepth: number): boolean {
  for (const node of nodes) {
    if (node.kind === 'section') {
      if (gapList(node, scope, kinds, listDepth)) return true
      const next = gapScope(node, scope, kinds, listDepth)
      if (walkGapSyntax(node.children, next.scope, kinds, next.depth)) return true
      continue
    }
    if (node.kind === 'element' && elementUsesGapSyntax(node)) return true
    if (node.kind === 'element' && walkGapSyntax(node.children, scope, kinds, listDepth)) return true
  }
  return false
}

function gapList(node: Extract<AstNode, { kind: 'section' }>, scope: ScopeFields, kinds: Kinds, listDepth: number): boolean {
  return !node.inverse && kindOf(node.name, scope, kinds) === 'list' && listDepth >= 2
}

function gapScope(node: Extract<AstNode, { kind: 'section' }>, scope: ScopeFields, kinds: Kinds, listDepth: number): { scope: ScopeFields; depth: number } {
  const kind = kindOf(node.name, scope, kinds)
  const next: ScopeFields = { item: scope.item, listName: scope.listName }
  if (node.inverse || kind !== 'list') return { scope: next, depth: listDepth }
  const field = listField(node.name, scope, kinds)
  next.item = field?.children ?? []
  next.listName = node.name
  return { scope: next, depth: listDepth + 1 }
}

function elementUsesGapSyntax(node: Extract<AstNode, { kind: 'element' }>): boolean {
  return node.condAttrs.length > 0 || node.attrs.some(attrUsesGapSyntax)
}

function attrUsesGapSyntax(attr: Attr): boolean {
  if (isPrefixedHref(attr.value)) return true
  if (attr.name.toLowerCase() === 'class' && typeof attr.value === 'string' && attr.value.includes(' ')) return true
  return isClassBind(attr.value) && attr.value.pieces.some((piece) => piece.kind === 'when')
}

export function compileTemplate(source: string, input: CompileTemplateInput): CompiledTemplate {
  const surface = input.surface ?? 'section'
  const parser = new Parser(source, surface)
  const nodes = parser.parse()
  const root = singleRoot(nodes)
  const kinds: Kinds = { fields: input.fields, computed: input.computed, settings: input.settings ?? [] }
  const ids = new Set<string>()
  const rootScope: ScopeFields = { item: null, listName: null }
  // Ids are collected while attributes are checked, and url(#id) needs the set first.
  // A first walk records ids, a second walk checks urls. validate does both in one walk,
  // so a forward reference to an id declared later would fail. Collect ids first.
  collectIds(nodes, ids, 0, rootScope, kinds)
  validate(nodes, rootScope, kinds, ids, 0, surface)
  return (data, hooks) => {
    const vnode = renderNode(root, { item: null, listName: null }, data, hooks, input.imageSlots, rootScope, kinds)
    if (!vnode || typeof vnode === 'string' || Array.isArray(vnode)) throw new TemplateRejected(1, 1, 'Use one root element.')
    return vnode
  }
}

function collectIds(nodes: AstNode[], ids: Set<string>, listDepth: number, scope: ScopeFields, kinds: Kinds): void {
  for (const node of nodes) {
    if (node.kind === 'element') {
      for (const attr of node.attrs) {
        if (attr.name.toLowerCase() !== 'id' || typeof attr.value !== 'string') continue
        if (listDepth > 0) throw new TemplateRejected(attr.line, attr.column, 'An id cannot sit inside a list.')
        if (!CLASS_ID.test(attr.value)) throw new TemplateRejected(attr.line, attr.column, `The id "${clipToken(attr.value)}" is not valid. Use letters, numbers, _, : or -.`)
        if (ids.has(attr.value)) throw new TemplateRejected(attr.line, attr.column, 'This id is already used.')
        ids.add(attr.value)
      }
      collectIds(node.children, ids, listDepth, scope, kinds)
    } else if (node.kind === 'section') {
      const kind = kindOf(node.name, scope, kinds)
      const next: ScopeFields = { item: scope.item, listName: scope.listName }
      let nextDepth = listDepth
      if (!node.inverse && kind === 'list') {
        const field = listField(node.name, scope, kinds)
        next.item = field?.children ?? []
        next.listName = node.name
        nextDepth = listDepth + 1
      }
      collectIds(node.children, ids, nextDepth, next, kinds)
    }
  }
}
