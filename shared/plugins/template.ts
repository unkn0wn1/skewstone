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

export interface TemplateSetting {
  name: string
  type: 'string' | 'number' | 'boolean' | 'enum'
}

export interface CompileTemplateInput {
  fields: CompiledField[]
  computed: ComputedField[]
  settings?: TemplateSetting[]
  imageSlots?: Record<string, { width: number; height: number }>
  /** Chrome templates may use header and footer tags, links, and one nested menu list. */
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

/** One class token, or a token immediately followed by `{{path}}`. Pieces are separated by one space. */
type ClassPiece =
  | { kind: 'text'; text: string }
  | { kind: 'bind'; prefix: string; path: string }

type ClassBind = { kind: 'class-bind'; pieces: ClassPiece[] }

const CLASS_PIECE_MAX = 12

type AttrValue = string | Expr | ClassBind

type Attr = { name: string; value: AttrValue; line: number; column: number }

function isClassBind(value: AttrValue): value is ClassBind {
  return typeof value !== 'string' && value.kind === 'class-bind'
}

type AstNode =
  | { kind: 'text'; text: string }
  | { kind: 'mustache'; expr: Expr; line: number; column: number }
  | { kind: 'element'; tag: string; attrs: Attr[]; children: AstNode[] }
  | { kind: 'section'; name: string; inverse: boolean; children: AstNode[]; line: number; column: number }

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
    return this.parseContent({ endTag: null, section: null, inSvg: false })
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

  private expect(text: string, at: { line: number; column: number }): void {
    if (!this.startsWith(text)) this.fail(at, 'This template is not valid.')
    for (let n = 0; n < text.length; n++) this.bump()
  }

  private parseContent(opts: { endTag: string | null; section: string | null; inSvg: boolean }): AstNode[] {
    const nodes: AstNode[] = []
    while (!this.eof()) {
      if (this.startsWith('</')) {
        if (!opts.endTag) this.fail(this.pos(), 'This closing tag does not match.')
        const at = this.pos()
        const name = this.readEndTag()
        if (name !== opts.endTag) this.fail(at, 'This closing tag does not match.')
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
    if (opts.endTag || opts.section) this.fail(this.pos(), 'Close the open tag.')
    return nodes
  }

  private readRawText(): string {
    const start = this.i
    while (!this.eof() && !this.startsWith('<') && !this.startsWith('{{')) this.bump()
    if (this.i === start) this.fail(this.pos(), 'This template is not valid.')
    return this.source.slice(start, this.i)
  }

  /** Returns the section-close sentinel when the matching end tag is consumed. */
  private parseMustache(opts: { endTag: string | null; section: string | null; inSvg: boolean }): AstNode | 'closed' {
    const at = this.pos()
    this.expect('{{', at)
    this.skipSpace()
    const sigil = this.peek()
    if (sigil === '!') {
      this.bump()
      this.readComment(at)
      return { kind: 'text', text: '' }
    }
    if (sigil === '#' || sigil === '^' || sigil === '/') {
      const kind = this.bump()
      this.skipSpace()
      const name = this.readSectionName(at)
      this.skipSpace()
      this.expect('}}', at)
      if (kind === '/') {
        if (opts.section !== name) this.fail(at, 'This closing tag does not match.')
        return 'closed'
      }
      const children = this.parseContent({
        endTag: null,
        section: name,
        inSvg: opts.inSvg,
      })
      return { kind: 'section', name, inverse: kind === '^', children, line: at.line, column: at.column }
    }
    const expr = this.parseExpr(at)
    return { kind: 'mustache', expr, line: at.line, column: at.column }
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
    this.fail(at, 'This template is not valid.')
  }

  private parseExpr(at: { line: number; column: number }): Expr {
    const name = this.readToken(at)
    this.skipSpace()
    if (name.includes('-') || (HELPERS.has(name) && this.startsArg())) {
      if (!HELPERS.has(name)) this.fail(at, 'This helper is not valid.')
      const args: Arg[] = []
      while (!this.startsWith('}}')) {
        if (this.eof()) this.fail(at, 'This template is not valid.')
        this.skipSpace()
        if (this.startsWith('}}')) break
        args.push(this.readArg(at))
        this.skipSpace()
      }
      this.expect('}}', at)
      return { kind: 'helper', name, args }
    }
    const parts = [name]
    while (this.peek() === '.') {
      this.bump()
      parts.push(this.readIdent(at))
    }
    this.skipSpace()
    this.expect('}}', at)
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
    if (!this.isIdentStart(ch)) this.fail(at, 'This template is not valid.')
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
    if (token.includes('-')) this.fail(at, 'This template is not valid.')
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
    if (this.peek() === '/' || this.peek() === '!' || this.peek() === '?') this.fail(at, 'This tag is not allowed.')
    const raw = this.readTagName(at)
    const attrs = this.parseAttrs(at)
    let selfClose = false
    this.skipSpace()
    if (this.peek() === '/') {
      selfClose = true
      this.bump()
    }
    this.skipSpace()
    if (this.peek() !== '>') this.fail(at, 'This template is not valid.')
    this.bump()
    const tag = canonicalTag(raw, inSvg, this.surface)
    if (!tag) this.fail(at, 'This tag is not allowed.')
    const childSvg = inSvg || tag === 'svg'
    const children = selfClose || VOID_TAGS.has(tag) ? [] : this.parseContent({ endTag: tag, section: null, inSvg: childSvg })
    return { kind: 'element', tag, attrs, children }
  }

  private readTagName(at: { line: number; column: number }): string {
    if (!this.isIdentStart(this.peek())) this.fail(at, 'This tag is not allowed.')
    const start = this.i
    this.bump()
    while (this.isIdentPart(this.peek())) this.bump()
    return this.source.slice(start, this.i)
  }

  private readEndTag(): string {
    const at = this.pos()
    this.expect('</', at)
    this.skipSpace()
    const name = this.readTagName(at)
    this.skipSpace()
    if (this.peek() !== '>') this.fail(at, 'This template is not valid.')
    this.bump()
    return canonicalTag(name, true, this.surface) ?? canonicalTag(name, false, this.surface) ?? name.toLowerCase()
  }

  private parseAttrs(at: { line: number; column: number }): Attr[] {
    const attrs: Attr[] = []
    const seen = new Set<string>()
    while (!this.eof()) {
      this.skipSpace()
      const ch = this.peek()
      if (ch === '>' || ch === '/' || ch === '') break
      const attrAt = this.pos()
      const rawName = this.readAttrName(attrAt)
      this.skipSpace()
      if (this.peek() !== '=') this.fail(attrAt, 'This template is not valid.')
      this.bump()
      this.skipSpace()
      const value = this.readAttrValue(attrAt, rawName)
      if (seen.has(rawName.toLowerCase())) this.fail(attrAt, 'This attribute is repeated.')
      seen.add(rawName.toLowerCase())
      attrs.push({ name: rawName, value, line: attrAt.line, column: attrAt.column })
    }
    if (this.eof()) this.fail(at, 'This template is not valid.')
    return attrs
  }

  private readAttrName(at: { line: number; column: number }): string {
    const ch = this.peek()
    if (!this.isIdentStart(ch)) this.fail(at, 'This attribute is not allowed.')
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
    if (quote !== '"' && quote !== "'") this.fail(at, 'This template is not valid.')
    this.bump()
    this.skipSpace()
    if (this.startsWith('{{')) {
      if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
      const exprAt = this.pos()
      this.expect('{{', exprAt)
      const expr = this.parseExpr(exprAt)
      this.skipSpace()
      if (this.peek() !== quote) this.fail(at, 'This template is not valid.')
      this.bump()
      return expr
    }
    if (attrName.toLowerCase() === 'class') return this.readClassAttr(at, quote)
    let value = ''
    while (!this.eof() && this.peek() !== quote) {
      if (this.startsWith('{{')) this.fail(this.pos(), 'This template is not valid.')
      value += this.bump()
      if (value.length > 4000) this.fail(at, 'This template is not valid.')
    }
    if (this.peek() !== quote) this.fail(at, 'This template is not valid.')
    this.bump()
    return value
  }

  /**
   * Class tokens separated by one space. A token glued to `{{path}}` is a binding.
   * A value with no binding stays a literal, so `class="one two"` is still refused later.
   * A value that is only `{{path}}` never reaches here.
   */
  private readClassAttr(at: { line: number; column: number }, quote: string): AttrValue {
    const pieces: ClassPiece[] = []
    let raw = 0
    if (this.peek() === quote) {
      this.bump()
      return ''
    }
    while (!this.eof() && this.peek() !== quote) {
      const read = this.readClassPiece(at, quote, pieces.length > 0)
      raw += read.raw
      if (raw > 4000 || pieces.length >= CLASS_PIECE_MAX) this.fail(at, 'This template is not valid.')
      pieces.push(read.piece)
    }
    if (this.peek() !== quote) this.fail(at, 'This template is not valid.')
    this.bump()
    if (!pieces.some((piece) => piece.kind === 'bind')) return pieces.map((piece) => (piece.kind === 'text' ? piece.text : '')).join(' ')
    return { kind: 'class-bind', pieces }
  }

  private readClassPiece(at: { line: number; column: number }, quote: string, spaced: boolean): { piece: ClassPiece; raw: number } {
    const raw = spaced ? this.readClassGap(at, quote) : 0
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    if (this.startsWith('{{')) this.fail(at, 'This template is not valid.')
    const token = this.readClassToken()
    if (!token) this.fail(at, 'This template is not valid.')
    if (!this.startsWith('{{')) return { piece: { kind: 'text', text: token }, raw: raw + token.length }
    return { piece: this.readClassBinding(at, quote, token), raw: raw + token.length }
  }

  private readClassGap(at: { line: number; column: number }, quote: string): number {
    if (this.peek() !== ' ') this.fail(at, 'This template is not valid.')
    this.bump()
    const next = this.peek()
    if (next === ' ' || next === quote || next === '\t' || next === '\n' || next === '\r') this.fail(at, 'This template is not valid.')
    return 1
  }

  private readClassBinding(at: { line: number; column: number }, quote: string, token: string): ClassPiece {
    if (this.startsWith('{{{')) this.fail(this.pos(), 'This template cannot include raw HTML.')
    const exprAt = this.pos()
    this.expect('{{', exprAt)
    const expr = this.parseExpr(exprAt)
    if (expr.kind !== 'path') this.fail(exprAt, 'This template is not valid.')
    if (this.peek() !== quote && this.peek() !== ' ') this.fail(at, 'This template is not valid.')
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
    return CLASS_ID.test(token) ? token : ''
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
  if (setting && parts.length === 1) return setting.type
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
    for (const attr of node.attrs) {
      const canonical = canonicalAttr(node.tag, attr.name, surface)
      if (!canonical) throw new TemplateRejected(attr.line, attr.column, 'This attribute is not allowed.')
      attr.name = canonical
      if (isClassBind(attr.value)) checkClassBind(attr, scope, kinds)
      else if (typeof attr.value === 'string') checkLiteralAttr(node.tag, attr, ids, listDepth, surface)
      else checkAttrExpr(node.tag, attr, scope, kinds, surface)
    }
    validate(node.children, scope, kinds, ids, listDepth, surface)
  }
}

function sectionFrame(node: Extract<AstNode, { kind: 'section' }>, scope: ScopeFields, kinds: Kinds, listDepth: number, surface: TemplateSurface): { scope: ScopeFields; depth: number } {
  const kind = kindOf(node.name, scope, kinds)
  const allowed = !!kind && (SECTION_KINDS.has(kind) || (surface === 'chrome' && kind === 'object'))
  if (!allowed) throw new TemplateRejected(node.line, node.column, 'This field is not on the block.')
  // A menu item may hold one list of children. A section template still cannot nest lists.
  const maxList = surface === 'chrome' ? 1 : 0
  if (kind === 'list' && !node.inverse && listDepth > maxList) throw new TemplateRejected(node.line, node.column, 'A list cannot contain another list.')
  const next: ScopeFields = { item: scope.item, listName: scope.listName }
  if (node.inverse || kind !== 'list') return { scope: next, depth: listDepth }
  const field = findCompiled(node.name, scope, kinds)
  next.item = field?.children ?? []
  next.listName = node.name
  return { scope: next, depth: listDepth + 1 }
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

function checkClassBind(attr: Attr, scope: ScopeFields, kinds: Kinds): void {
  if (!isClassBind(attr.value)) return
  for (const piece of attr.value.pieces) {
    if (piece.kind === 'text') {
      const lower = piece.text.toLowerCase()
      if (lower.includes('javascript:') || lower.includes('vbscript:')) {
        throw new TemplateRejected(attr.line, attr.column, 'Only a local reference is allowed here.')
      }
      continue
    }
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
  if (attr.name === 'class' || attr.name === 'id') {
    if (!CLASS_ID.test(value)) throw new TemplateRejected(attr.line, attr.column, 'This class or id is not valid.')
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

function checkAttrExpr(tag: string, attr: Attr, scope: ScopeFields, kinds: Kinds, surface: TemplateSurface = 'section'): void {
  if (typeof attr.value === 'string') return
  if (isClassBind(attr.value)) throw new TemplateRejected(attr.line, attr.column, 'This class or id is not valid.')
  if (attr.name === 'class' || attr.name === 'id') throw new TemplateRejected(attr.line, attr.column, 'This class or id is not valid.')
  if (attr.name === 'clip-path') throw new TemplateRejected(attr.line, attr.column, 'Only a local reference is allowed here.')
  if (checkChromeExpr(attr, scope, kinds, surface)) return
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

function writeAttr(props: Record<string, string | number>, attr: Attr, scope: RenderScope, data: TemplateData, hooks: TemplateHooks, slots: CompileTemplateInput['imageSlots']): void {
  if (isClassBind(attr.value)) {
    props[attr.name] = attr.value.pieces.map((piece) => {
      if (piece.kind === 'text') return piece.text
      const chosen = lookup(piece.path, scope, data)
      return piece.prefix + (typeof chosen === 'string' ? chosen : '')
    }).join(' ')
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
  for (const attr of node.attrs) writeAttr(props, attr, scope, data, hooks, slots)
  const children = renderNodes(node.children, scope, data, hooks, slots, schema, kinds)
  return children.length ? h(node.tag, props, children) : h(node.tag, props)
}

const PRESENCE_KINDS = new Set<ValueKind>(['image', 'link', 'richtext', 'number'])

function classIsExtended(bind: ClassBind): boolean {
  let binds = 0
  for (const piece of bind.pieces) {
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
        const field = (scope.item ?? kinds.fields).find((item) => item.name === node.name)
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
    return walkSyntax(new Parser(source).parse(), { item: null, listName: null }, kinds)
  } catch {
    return false
  }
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
        if (!CLASS_ID.test(attr.value)) throw new TemplateRejected(attr.line, attr.column, 'This class or id is not valid.')
        if (ids.has(attr.value)) throw new TemplateRejected(attr.line, attr.column, 'This id is already used.')
        ids.add(attr.value)
      }
      collectIds(node.children, ids, listDepth, scope, kinds)
    } else if (node.kind === 'section') {
      const kind = kindOf(node.name, scope, kinds)
      const next: ScopeFields = { item: scope.item, listName: scope.listName }
      let nextDepth = listDepth
      if (!node.inverse && kind === 'list') {
        const field = findCompiled(node.name, scope, kinds)
        next.item = field?.children ?? []
        next.listName = node.name
        nextDepth = listDepth + 1
      }
      collectIds(node.children, ids, nextDepth, next, kinds)
    }
  }
}
