// Structured rich text. Stored as JSON, rendered by our code, never stored as HTML.
// See docs/decisions/0010-zod-versioned-blocks-structured-rich-text.md.
import { z } from 'zod'

const SAFE_SCHEMES = ['https:', 'http:', 'mailto:', 'tel:']

/** True for https, http, mailto and tel links, and for site paths such as "/about" or "#donate". */
export function isSafeHref(href: string): boolean {
  const value = href.trim()
  if (value.length === 0 || value.length > 2048) return false
  if (value.startsWith('/') && !value.startsWith('//')) return true
  if (value.startsWith('#')) return true
  try {
    const url = new URL(value)
    return SAFE_SCHEMES.includes(url.protocol)
  } catch {
    return false
  }
}

export const safeHref = z.string().refine(isSafeHref, { message: 'Links must start with https://, http://, mailto:, tel:, / or #.' })

const markSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bold') }).strict(),
  z.object({ type: z.literal('italic') }).strict(),
  z.object({ type: z.literal('link'), href: safeHref }).strict(),
])

export const textNode = z
  .object({
    type: z.literal('text'),
    text: z.string().min(1).max(10000),
    marks: z.array(markSchema).max(3).optional(),
  })
  .strict()

const inline = z.array(textNode).max(500)

export const paragraphNode = z.object({ type: z.literal('paragraph'), content: inline.optional() }).strict()
export const headingNode = z
  .object({
    type: z.literal('heading'),
    level: z.union([z.literal(2), z.literal(3), z.literal(4)]).meta({ description: 'Heading level. 2, 3 or 4. There is no level 1.', examples: [2] }),
    content: inline.optional(),
  })
  .strict()
export const listItemNode = z.object({ type: z.literal('listItem'), content: z.array(paragraphNode).min(1).max(20) }).strict()
export const bulletListNode = z.object({ type: z.literal('bulletList'), content: z.array(listItemNode).min(1).max(100) }).strict()
export const orderedListNode = z.object({ type: z.literal('orderedList'), content: z.array(listItemNode).min(1).max(100) }).strict()
export const blockquoteNode = z.object({ type: z.literal('blockquote'), content: z.array(paragraphNode).min(1).max(20) }).strict()

export const richTextBlockNode = z.discriminatedUnion('type', [paragraphNode, headingNode, bulletListNode, orderedListNode, blockquoteNode])

export const richTextDoc = z
  .object({
    type: z.literal('doc'),
    content: z.array(richTextBlockNode).max(500),
  })
  .strict()

export type RichTextDoc = z.infer<typeof richTextDoc>
export type RichTextNode = z.infer<typeof richTextBlockNode>
export type TextNode = z.infer<typeof textNode>

export function emptyRichText(): RichTextDoc {
  return { type: 'doc', content: [] }
}

/** A simple doc from plain paragraphs, for seeds and tests. */
export function richTextFromParagraphs(paragraphs: string[]): RichTextDoc {
  return { type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined })) }
}

function inlineText(nodes: TextNode[] | undefined): string {
  return (nodes ?? []).map((n) => n.text).join('')
}

/** Plain text, for checks, search and AI context. */
export function richTextToPlain(doc: RichTextDoc | null | undefined): string {
  const parts: string[] = []
  // Tolerate a half-made value (an empty list item, a string from older data) instead of breaking the editor.
  if (typeof doc === 'string') return doc
  for (const node of doc?.content ?? []) {
    if (node.type === 'paragraph' || node.type === 'heading') parts.push(inlineText(node.content))
    else if (node.type === 'blockquote') for (const p of node.content) parts.push(inlineText(p.content))
    else for (const item of node.content ?? []) for (const p of item.content ?? []) parts.push(inlineText(p.content))
  }
  return parts.join('\n')
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderInline(nodes: TextNode[] | undefined): string {
  return (nodes ?? [])
    .map((node) => {
      let html = escapeHtml(node.text)
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') html = `<strong>${html}</strong>`
        else if (mark.type === 'italic') html = `<em>${html}</em>`
        else if (mark.type === 'link' && isSafeHref(mark.href)) html = `<a href="${escapeHtml(mark.href)}">${html}</a>`
      }
      return html
    })
    .join('')
}

/** True when a page, footer or other JSON value stores a rich-text quote. */
export function containsBlockquote(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(containsBlockquote)
  const rec = value as Record<string, unknown>
  if (rec.type === 'blockquote') return true
  for (const child of Object.values(rec)) if (containsBlockquote(child)) return true
  return false
}

const QUOTE_LINE = /^>\s?(.*)$/

/** Inspector text: one line per paragraph, with "> " on lines that belong to a quote. Marks are not shown. */
export function richTextToEditorText(doc: RichTextDoc | null | undefined): string {
  if (typeof doc === 'string') return doc
  const lines: string[] = []
  for (const node of doc?.content ?? []) {
    if (node.type === 'blockquote') {
      for (const p of node.content) lines.push(`> ${inlineText(p.content)}`)
      continue
    }
    if (node.type === 'paragraph' || node.type === 'heading') {
      lines.push(inlineText(node.content))
      continue
    }
    for (const item of node.content) for (const p of item.content) lines.push(inlineText(p.content))
  }
  return lines.join('\n')
}

function editorParagraph(line: string): z.infer<typeof paragraphNode> {
  return line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' }
}

/** One paragraph per line. Consecutive ">" lines are one quote. Blank lines are skipped. */
export function richTextFromEditorText(text: string): RichTextDoc {
  const content: RichTextDoc['content'] = []
  let quote: z.infer<typeof paragraphNode>[] = []
  const flush = () => {
    if (!quote.length) return
    content.push({ type: 'blockquote', content: quote })
    quote = []
  }
  for (const line of text.split('\n')) {
    const quoted = QUOTE_LINE.exec(line)
    if (line.startsWith('>') && quoted) {
      quote.push(editorParagraph(quoted[1] ?? ''))
      continue
    }
    flush()
    if (line.length === 0) continue
    content.push(editorParagraph(line))
  }
  flush()
  if (!content.length) content.push({ type: 'paragraph' })
  return { type: 'doc', content }
}

/** Quote or unquote the lines touched by a selection. A mixed selection becomes a quote. */
export function toggleEditorQuote(source: string, start: number, end: number): { text: string; start: number; end: number } {
  const len = source.length
  const from = Math.max(0, Math.min(start, end, len))
  const to = Math.max(0, Math.min(Math.max(start, end), len))
  const lineStart = source.lastIndexOf('\n', Math.max(0, from - 1)) + 1
  const blockEnd = to > from && source[to - 1] === '\n' ? to - 1 : source.indexOf('\n', to) === -1 ? len : source.indexOf('\n', to)
  const endAt = Math.max(lineStart, blockEnd)
  const lines = source.slice(lineStart, endAt).split('\n')
  const quoted = lines.every((line) => line.startsWith('>'))
  const nextLines = quoted ? lines.map((line) => line.replace(/^>\s?/, '')) : lines.map((line) => `> ${line.replace(/^>\s?/, '')}`)
  const nextBlock = nextLines.join('\n')
  return { text: source.slice(0, lineStart) + nextBlock + source.slice(endAt), start: lineStart, end: lineStart + nextBlock.length }
}

/** Render to HTML. Every string is escaped; links are re-checked. Input must already be validated. */
export function renderRichText(doc: RichTextDoc): string {
  return doc.content
    .map((node) => {
      switch (node.type) {
        case 'paragraph':
          return `<p>${renderInline(node.content)}</p>`
        case 'heading':
          return `<h${node.level}>${renderInline(node.content)}</h${node.level}>`
        case 'bulletList':
        case 'orderedList': {
          const tag = node.type === 'bulletList' ? 'ul' : 'ol'
          const items = node.content.map((item) => `<li>${item.content.map((p) => `<p>${renderInline(p.content)}</p>`).join('')}</li>`).join('')
          return `<${tag}>${items}</${tag}>`
        }
        case 'blockquote':
          return `<blockquote>${node.content.map((p) => `<p>${renderInline(p.content)}</p>`).join('')}</blockquote>`
      }
    })
    .join('')
}
