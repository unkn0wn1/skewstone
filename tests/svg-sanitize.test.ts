import { describe, expect, it } from 'vitest'
import { SvgSanitiseError, looksLikeSvg, sanitizeSvg } from '../shared/svg-sanitize'

const wrap = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`

describe('sanitizeSvg', () => {
  it('keeps a simple drawing and strips scripts, event handlers, foreign objects and external references', () => {
    const dirty = wrap(
      `<circle r="4" fill="red" onclick="alert(1)"/><script>alert(1)</script><foreignObject><iframe src="https://evil.example"></iframe></foreignObject><use href="https://evil.example/x.svg#a"/><a href="javascript:alert(1)"><path d="M0 0h1"/></a>`,
    )
    expect(looksLikeSvg(Buffer.from(dirty))).toBe(true)
    const clean = sanitizeSvg(dirty)
    expect(clean).toContain('<circle')
    expect(clean).toContain('fill="red"')
    expect(clean).not.toMatch(/script/i)
    expect(clean).not.toMatch(/onclick/i)
    expect(clean).not.toMatch(/foreignObject/i)
    expect(clean).not.toMatch(/iframe/i)
    expect(clean).not.toMatch(/javascript:/i)
    expect(clean).not.toMatch(/https:\/\/evil/)
    expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"')
  })

  it('allows same-document fragment references on use', () => {
    const clean = sanitizeSvg(wrap('<defs><path id="p" d="M0 0h1"/></defs><use href="#p"/>'))
    expect(clean).toContain('href="#p"')
  })

  it('rejects files that are not SVG or that declare entities', () => {
    expect(() => sanitizeSvg('<html><svg></svg></html>')).toThrow(SvgSanitiseError)
    expect(looksLikeSvg(Buffer.from('<html>nope</html>'))).toBe(false)
    const huge = `<svg xmlns="http://www.w3.org/2000/svg">${'a'.repeat(1024 * 1024)}</svg>`
    expect(() => sanitizeSvg(huge)).toThrow(/too big/i)
  })

  it('hardens <style> against CSS escapes, comments, XML entities and @-rules while preserving #fragment url()', () => {
    const safe = sanitizeSvg(wrap('<defs><linearGradient id="grad"/></defs><style>/* banner */ rect { fill: url(#grad); stroke: #111; }</style><rect width="10" height="10"/>'))
    expect(safe).toContain('<style>rect{fill:url(#grad);stroke:#111}</style>')
    expect(safe).not.toContain('banner')

    // Child combinator '>' is XML-escaped inside <style> so no unescaped &, < or > is emitted.
    const combinator = sanitizeSvg(wrap('<style>g &gt; rect { fill: url(#grad); }</style><g><rect width="1" height="1"/></g>'))
    expect(combinator).toContain('<style>g&gt;rect{fill:url(#grad)}</style>')

    const hostileStyles = [
      String.raw`rect { fill: \75rl(https://evil.test); }`,
      String.raw`rect { fill: \75rl("https://evil.test"); }`,
      String.raw`rect { fill: \75 rl("https://evil.test"); }`,
      'rect { fill: u/**/rl(https://evil.test); }',
      'rect { fill: u/**/rl("https://evil.test"); }',
      'rect { fill: url(/*c*/https://evil.test); }',
      'rect { fill: &#x75;rl(https://evil.test); }',
      'rect { fill: &#117;rl(https://evil.test); }',
      'rect { fill: &#x00000075;rl(https://evil.test); }',
      '@import url(https://evil.test/x.css); rect { fill: red; }',
      '@font-face { font-family: x; src: url(https://evil.test/f.woff2); }',
      '@keyframes spin { from { opacity: 0 } to { opacity: 1 } }',
      'rect { width: expression(alert(1)); }',
      'rect { fill: url(javascript:alert(1)); }',
    ]
    for (const css of hostileStyles) {
      const clean = sanitizeSvg(wrap(`<style>${css}</style><rect width="5" height="5"/>`))
      expect(clean, css).toContain('<style></style>')
      expect(clean, css).toContain('<rect width="5" height="5"/>')
      expect(clean, css).not.toContain('evil.test')
      expect(clean, css).not.toContain('@import')
    }
  })

  it('hardens inline style attributes against CSS escape, comment and entity bypasses while preserving safe styles', () => {
    const safe = sanitizeSvg(wrap('<rect style="fill: url(#grad); stroke: #000; /* ok */" width="5" height="5"/>'))
    expect(safe).toContain('style="fill:url(#grad);stroke:#000"')

    const hostileAttrs = [
      String.raw`fill: \75rl(https://evil.test)`,
      String.raw`fill: \75rl(&quot;https://evil.test&quot;)`,
      'fill: u/**/rl(https://evil.test)',
      'fill: u/**/rl(&quot;https://evil.test&quot;)',
      'fill: &#x75;rl(https://evil.test)',
      'width: expression(alert(1))',
      'fill: url(javascript:alert(1))',
      'fill: url(https://evil.test/track.png)',
    ]
    for (const style of hostileAttrs) {
      const clean = sanitizeSvg(wrap(`<rect width="5" style="${style}" height="5"/>`))
      expect(clean, style).toContain('<rect width="5" height="5"/>')
      expect(clean, style).not.toContain('style=')
      expect(clean, style).not.toContain('evil.test')
    }
  })

  it('does not corrupt outer SVG structure on malformed closing tags inside <script> or <foreignObject>', () => {
    const expected = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewbox="0 0 10 10">${inner}</svg>`

    const scriptStray = sanitizeSvg(wrap('<g><script></foo>alert(1)</script><circle r="3"/></g>'))
    expect(scriptStray).toBe(expected('<g><circle r="3"/></g>'))

    const scriptOuterClose = sanitizeSvg(wrap('<g><script></g>alert(1)</script><circle r="3"/></g>'))
    expect(scriptOuterClose).toBe(expected('<g><circle r="3"/></g>'))

    const foreignNested = sanitizeSvg(wrap('<g><foreignObject><div><span></foo></foreignObject><rect width="2" height="2"/></g>'))
    expect(foreignNested).toBe(expected('<g><rect width="2" height="2"/></g>'))
  })
})
