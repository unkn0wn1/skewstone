import { describe, expect, it } from 'vitest'
import { isSafeHref, renderRichText, richTextDoc, richTextFromEditorText, richTextToEditorText, toggleEditorQuote, type RichTextDoc } from '../shared/richtext'

const beforeQuotes: RichTextDoc = {
  type: 'doc',
  content: [
    { type: 'heading', level: 2, content: [{ type: 'text', text: 'Hello' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Give', marks: [{ type: 'link', href: 'https://example.org' }] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }] },
  ],
}

describe('rich text', () => {
  it('accepts the small structured format', () => {
    expect(richTextDoc.safeParse(beforeQuotes).success).toBe(true)
  })

  it('still accepts a document written before quotes existed', () => {
    expect(richTextDoc.safeParse(beforeQuotes).success).toBe(true)
    expect(renderRichText(beforeQuotes)).not.toContain('blockquote')
  })

  it('accepts a quote of paragraphs and rejects anything else inside it', () => {
    const quote = {
      type: 'blockquote',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A second chance.', marks: [{ type: 'bold' }] }] }],
    }
    expect(richTextDoc.safeParse({ type: 'doc', content: [quote] }).success).toBe(true)
    expect(richTextDoc.safeParse({ type: 'doc', content: [{ ...quote, cite: 'javascript:alert(1)' }] }).success).toBe(false)
    expect(richTextDoc.safeParse({ type: 'doc', content: [{ type: 'blockquote', content: [] }] }).success).toBe(false)
    expect(richTextDoc.safeParse({ type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'heading', level: 2, content: [] }] }] }).success).toBe(false)
    expect(richTextDoc.safeParse({ type: 'doc', content: [{ type: 'blockquote', content: [quote] }] }).success).toBe(false)
  })

  it('renders a quote as a blockquote and escapes its text', () => {
    const html = renderRichText({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script>' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'more', marks: [{ type: 'link', href: 'https://example.org/a' }] }] },
          ],
        },
      ],
    })
    expect(html).toBe('<blockquote><p>&lt;script&gt;alert(1)&lt;/script&gt;</p><p><a href="https://example.org/a">more</a></p></blockquote>')
    expect(html).not.toContain('<script>')
  })

  it('turns a Quote toolbar selection into a quote and back', () => {
    const quoted = toggleEditorQuote('Before\nThey gave him a second chance.\nAfter', 7, 20)
    expect(quoted.text).toBe('Before\n> They gave him a second chance.\nAfter')
    const doc = richTextFromEditorText(quoted.text)
    expect(richTextDoc.safeParse(doc).success).toBe(true)
    expect(doc.content.map((n) => n.type)).toEqual(['paragraph', 'blockquote', 'paragraph'])
    expect(richTextToEditorText(doc)).toBe(quoted.text)
    expect(toggleEditorQuote(quoted.text, quoted.start, quoted.end).text).toBe('Before\nThey gave him a second chance.\nAfter')
    expect(toggleEditorQuote('', 0, 0).text).toBe('> ')
  })

  it('rejects raw HTML nodes, unknown nodes and h1', () => {
    expect(richTextDoc.safeParse({ type: 'doc', content: [{ type: 'html', html: '<script>alert(1)</script>' }] }).success).toBe(false)
    expect(richTextDoc.safeParse({ type: 'doc', content: [{ type: 'heading', level: 1, content: [] }] }).success).toBe(false)
  })

  it('rejects javascript: and data: links', () => {
    for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,hi', '//evil.example', 'vbscript:x']) {
      expect(isSafeHref(href)).toBe(false)
      const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', href }] }] }] }
      expect(richTextDoc.safeParse(doc).success).toBe(false)
    }
    for (const href of ['https://a.org', 'mailto:a@b.org', 'tel:+44123', '/about', '#donate']) expect(isSafeHref(href)).toBe(true)
  })

  it('escapes text when rendering', () => {
    const html = renderRichText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '<img src=x onerror=alert(1)> & "q"' }] }] })
    expect(html).toBe('<p>&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;</p>')
  })
})
