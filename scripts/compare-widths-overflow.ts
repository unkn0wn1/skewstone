// Decide whether a box that sticks out past the viewport is actually visible.

export interface OverflowBox {
  display: string
  visibility: string
  width: number
  height: number
  inClosedDetails: boolean
  fullyClipped: boolean
  right: number
  viewportRight: number
}

export interface OverflowHit {
  selector: string
  right: number
  overflow: number
}

export interface OverflowReport {
  scrolls: boolean
  clientWidth: number
  scrollWidth: number
  elements: OverflowHit[]
}

/** True when the element is painted and its right edge sits past the viewport. */
export function countsAsVisibleOverflow(box: OverflowBox): boolean {
  if (box.display === 'none') return false
  if (box.visibility === 'hidden' || box.visibility === 'collapse') return false
  if (box.width <= 0 || box.height <= 0) return false
  if (box.inClosedDetails) return false
  if (box.fullyClipped) return false
  return box.right > box.viewportRight + 1
}

export function describeOverflow(url: string, width: number, report: OverflowReport): string {
  const host = new URL(url).host
  if (!report.scrolls && report.elements.length === 0) {
    return `  ${host} @ ${width}px: no horizontal scroll`
  }
  const lines = [
    `  ${host} @ ${width}px: horizontal scroll (scrollWidth ${report.scrollWidth} > clientWidth ${report.clientWidth})`,
  ]
  if (!report.scrolls) {
    lines[0] = `  ${host} @ ${width}px: elements past the right edge (page itself does not scroll)`
  }
  for (const hit of report.elements) {
    lines.push(`    ${hit.selector} sticks out by ${hit.overflow}px`)
  }
  if (report.scrolls && report.elements.length === 0) {
    lines.push('    (no visible overflowing element found; a hidden or clipped node may still widen the page)')
  }
  return lines.join('\n')
}

/**
 * Browser source for the overflow check. A string, so tsx cannot inject `__name`.
 * Closed menus often sit off-canvas under overflow:hidden; those boxes are skipped.
 */
export const COLLECT_PAGE_OVERFLOW = `(() => {
  const root = document.documentElement
  const viewportRight = root.clientWidth
  const hits = []
  const hidden = (el) => {
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true
    }
    return false
  }
  const closedDetails = (el) => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (node instanceof HTMLDetailsElement && !node.open) {
        const summary = node.querySelector(':scope > summary')
        if (!(summary && summary.contains(el))) return true
      }
    }
    return false
  }
  const clipped = (el, rect) => {
    for (let node = el.parentElement; node && node !== root; node = node.parentElement) {
      const style = getComputedStyle(node)
      const clip = (value) => value === 'hidden' || value === 'clip' || value === 'scroll' || value === 'auto'
      if (!(clip(style.overflowX) || clip(style.overflowY) || clip(style.overflow))) continue
      const box = node.getBoundingClientRect()
      const overlapX = Math.min(rect.right, box.right) - Math.max(rect.left, box.left)
      const overlapY = Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top)
      if (overlapX <= 0 || overlapY <= 0) return true
    }
    return false
  }
  const label = (el) => {
    const tag = el.tagName.toLowerCase()
    const id = el.id ? '#' + el.id : ''
    const cls = typeof el.className === 'string' && el.className.trim()
      ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.')
      : ''
    return tag + id + cls
  }
  const visit = (el, ancestorHit) => {
    if (hits.length >= 5) return
    const style = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    const visible = style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse'
    const paints = Number(style.opacity) !== 0
    const hit = visible && paints && rect.width > 0 && rect.height > 0 && rect.right > viewportRight + 1
      && !closedDetails(el) && !clipped(el, rect) && !hidden(el)
    if (hit && !ancestorHit) {
      hits.push({ selector: label(el), right: Math.round(rect.right), overflow: Math.round(rect.right - viewportRight) })
    }
    for (const child of el.children) visit(child, ancestorHit || hit)
  }
  if (document.body) visit(document.body, false)
  return { scrolls: root.scrollWidth > root.clientWidth, clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, elements: hits }
})()`
