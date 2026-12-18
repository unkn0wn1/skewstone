// The visitor search box: one in the header (when the site asks for it) and one in a Search section.
import { h, type VNode } from 'vue'

export function headerSearchOn(site: { search?: { enabled: boolean; targetPath: string | null }; header: { doc: { search?: boolean } } | null }): string | null {
  if (!site.search?.enabled || !site.header?.doc.search || !site.search.targetPath) return null
  return site.search.targetPath
}

export function searchFormNode(action: string, place: 'bar' | 'drawer' | 'reserve'): VNode {
  const id = `site-search-${place}`
  const reserve = place === 'reserve'
  return h(
    'form',
    {
      class: place === 'drawer' ? 'site-search site-search-drawer' : 'site-search site-search-bar',
      method: 'get',
      action,
      role: 'search',
      ...(reserve ? { tabindex: '-1' } : {}),
    },
    [
      h('label', { class: 'vh', for: id }, 'Search'),
      h('input', { id, type: 'search', name: 'q', placeholder: 'Search', ...(reserve ? { tabindex: '-1' } : {}) }),
      h('button', { type: 'submit', ...(reserve ? { tabindex: '-1' } : {}) }, 'Search'),
    ],
  )
}

export function searchSectionNode(blockId: string, props: Record<string, unknown>, pagePath: string): VNode {
  const heading = typeof props.heading === 'string' ? props.heading.trim() : ''
  const intro = typeof props.intro === 'string' ? props.intro.trim() : ''
  const placeholder = typeof props.placeholder === 'string' && props.placeholder.trim() ? props.placeholder.trim() : 'Search'
  const button = typeof props.buttonLabel === 'string' && props.buttonLabel.trim() ? props.buttonLabel.trim() : 'Search'
  const headingId = `search-heading-${blockId}`
  const inputId = `search-q-${blockId}`
  return h('div', { 'data-search-root': '' }, [
    heading ? h('h2', { id: headingId }, heading) : null,
    intro ? h('p', intro) : null,
    h('form', { class: 'site-search', method: 'get', action: pagePath || '/', role: 'search' }, [
      heading ? null : h('label', { class: 'site-search-label', for: inputId }, 'Search'),
      h('input', { id: inputId, type: 'search', name: 'q', placeholder, ...(heading ? { 'aria-labelledby': headingId } : {}) }),
      h('button', { type: 'submit' }, button),
      h('noscript', [h('p', 'Search runs in your browser. Turn on JavaScript to see results.')]),
    ]),
    h('div', { class: 'site-results' }, [
      h('h2', { tabindex: '-1', 'data-search-heading': '' }, 'Results'),
      h('p', { 'data-search-status': '', 'aria-live': 'polite' }),
      h('ul', { 'data-search-list': '' }),
    ]),
  ])
}
