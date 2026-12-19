// The builder canvas stretches the preview frame to the page height. Viewport units would then
// follow that frame, so a full-height hero grows every time the frame is measured. Pin those
// units to the device viewport the canvas is standing in for.

const VIEWPORT_UNIT = /(-?(?:\d+\.?\d*|\.\d+))(svh|dvh|lvh|vh)\b/gi
const VIEWPORT_SOURCE = 'data-sb-vh-src'

/** Rewrite vh, svh, dvh and lvh to pixels of `viewportHeight`. Leaves vw and other units alone. */
export function freezeViewportUnits(css: string, viewportHeight: number): string {
  if (!css || viewportHeight <= 0) return css
  VIEWPORT_UNIT.lastIndex = 0
  return css.replace(VIEWPORT_UNIT, (_match, raw: string) => {
    const px = (Number(raw) * viewportHeight) / 100
    const rounded = Math.round(px * 100) / 100
    return `${rounded}px`
  })
}

function pinStyle(style: HTMLStyleElement, viewportHeight: number) {
  const css = style.textContent ?? ''
  VIEWPORT_UNIT.lastIndex = 0
  if (VIEWPORT_UNIT.test(css)) style.setAttribute(VIEWPORT_SOURCE, css)
  if (!style.hasAttribute(VIEWPORT_SOURCE)) return
  const source = style.getAttribute(VIEWPORT_SOURCE) ?? ''
  const next = freezeViewportUnits(source, viewportHeight)
  if (style.textContent !== next) style.textContent = next
}

function pinInline(el: HTMLElement, viewportHeight: number) {
  const css = el.getAttribute('style') ?? ''
  VIEWPORT_UNIT.lastIndex = 0
  if (VIEWPORT_UNIT.test(css)) el.setAttribute(VIEWPORT_SOURCE, css)
  if (!el.hasAttribute(VIEWPORT_SOURCE)) return
  const source = el.getAttribute(VIEWPORT_SOURCE) ?? ''
  const next = freezeViewportUnits(source, viewportHeight)
  if (el.getAttribute('style') !== next) el.setAttribute('style', next)
}

/** Pin viewport units in every style tag and inline style of a preview document. */
export function pinPreviewViewportUnits(doc: Document, viewportHeight: number) {
  for (const style of doc.querySelectorAll('style')) pinStyle(style, viewportHeight)
  for (const el of doc.querySelectorAll<HTMLElement>('[style]')) pinInline(el, viewportHeight)
}
