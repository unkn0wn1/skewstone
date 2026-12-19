import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { rankSearch } from '../shared/search-index'
import { SEARCH_JS } from '../server/theme/search-js'

interface Node {
  tag: string
  attrs: Record<string, string>
  children: Node[]
  text: string
  value: string
  parent: Node | null
  listeners: Record<string, (this: Node, event: { preventDefault(): void }) => void>
  focused: boolean
}

function matches(node: Node, sel: string): boolean {
  if (sel === 'form.site-search') return node.tag === 'form' && (node.attrs.class ?? '').split(/\s+/).includes('site-search')
  if (sel === 'input[name="q"]') return node.tag === 'input' && node.attrs.name === 'q'
  if (sel.startsWith('[') && sel.endsWith(']')) return Object.prototype.hasOwnProperty.call(node.attrs, sel.slice(1, -1))
  return false
}

function find(node: Node, sel: string): Node | null {
  if (matches(node, sel)) return node
  for (const child of node.children) {
    const hit = find(child, sel)
    if (hit) return hit
  }
  return null
}

function findAll(node: Node, sel: string, out: Node[] = []): Node[] {
  if (matches(node, sel)) out.push(node)
  for (const child of node.children) findAll(child, sel, out)
  return out
}

function el(tag: string, attrs: Record<string, string> = {}) {
  const node: Node = { tag, attrs, children: [], text: '', value: '', parent: null, listeners: {}, focused: false }
  Object.defineProperty(node, 'textContent', {
    get: () => node.text,
    set: (value: string) => {
      node.text = String(value)
      node.children = []
    },
  })
  Object.defineProperty(node, 'firstChild', { get: () => node.children[0] ?? null })
  const api = node as Node & {
    setAttribute(k: string, v: string): void
    getAttribute(k: string): string | null
    appendChild(child: Node): Node
    removeChild(child: Node): void
    addEventListener(type: string, fn: Node['listeners'][string]): void
    focus(): void
    querySelector(sel: string): Node | null
  }
  api.setAttribute = (k, v) => {
    node.attrs[k] = v
  }
  api.getAttribute = (k) => node.attrs[k] ?? null
  api.appendChild = (child) => {
    child.parent = node
    node.children.push(child)
    return child
  }
  api.removeChild = (child) => {
    node.children = node.children.filter((item) => item !== child)
  }
  api.addEventListener = (type, fn) => {
    node.listeners[type] = fn
  }
  api.focus = () => {
    node.focused = true
  }
  api.querySelector = (sel) => find(node, sel)
  return api
}

function page(index: { v: number; pages: { path: string; title: string; description: string; text: string }[] }, search: string) {
  const fetched: string[] = []
  const root = el('div', { 'data-search-root': '' })
  const form = el('form', { class: 'site-search', action: '/search' })
  const input = el('input', { name: 'q', type: 'search' })
  const status = el('p', { 'data-search-status': '' })
  const list = el('ul', { 'data-search-list': '' })
  const heading = el('h2', { 'data-search-heading': '' })
  form.appendChild(input)
  root.appendChild(form)
  root.appendChild(heading)
  root.appendChild(status)
  root.appendChild(list)
  const document = {
    querySelector: (sel: string) => find(root, sel),
    querySelectorAll: (sel: string) => findAll(root, sel),
    createElement: (tag: string) => el(tag),
  }
  const location = { pathname: '/search', search, href: `https://example.org/search${search}` }
  runInNewContext(SEARCH_JS, {
    document,
    location,
    history: { pushState(_s: null, _t: string, next: string) { location.href = `https://example.org${next}`; location.search = next.includes('?') ? next.slice(next.indexOf('?')) : '' } },
    URL,
    URLSearchParams,
    fetch(url: string) {
      fetched.push(url)
      return Promise.resolve({ json: () => Promise.resolve(index) })
    },
  })
  return { fetched, status, list, heading, form, input, location }
}

const index = {
  v: 1,
  pages: [
    { path: '/dogs', title: '<b>Dogs</b>', description: '', text: 'A spaniel' },
    { path: '/cats', title: 'Cats', description: 'No dogs here', text: '' },
  ],
}

async function flush() {
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
}

describe('search.js', () => {
  it('ranks with the shared function and writes titles as text', async () => {
    const view = page(index, '?q=dogs')
    await flush()
    expect(view.fetched).toEqual(['/search/index.json'])
    const titles = view.list.children.map((item) => item.children[0]?.text)
    expect(titles).toEqual(rankSearch(index, 'dogs').map((hit) => hit.title))
    expect(titles[0]).toBe('<b>Dogs</b>')
    expect(view.heading.focused).toBe(true)
    expect(view.status.text).toBe('2 results')
  })

  it('does not fetch an empty query', async () => {
    const view = page(index, '')
    await flush()
    expect(view.fetched).toEqual([])
    view.input.value = '   '
    const submit = view.form.listeners.submit
    if (!submit) throw new Error('missing submit')
    submit.call(view.form, { preventDefault() {} })
    await flush()
    expect(view.fetched).toEqual([])
    expect(view.status.text).toBe('Type a word to search.')
  })

  it('lets a header form on another page navigate', async () => {
    const view = page(index, '')
    view.form.attrs.action = '/search'
    const location = { pathname: '/about' }
    let prevented = false
    const same = view.form.listeners.submit
    expect(typeof same).toBe('function')
    // The published page's own form compares the action with the current path. A mismatch does not cancel the submit.
    const foreign = el('form', { class: 'site-search', action: '/search' })
    runInNewContext(SEARCH_JS, {
      document: {
        querySelector: () => null,
        querySelectorAll: () => [foreign],
        createElement: (tag: string) => el(tag),
      },
      location,
      history: { pushState() {} },
      URL,
      URLSearchParams,
      fetch() {
        throw new Error('fetch')
      },
    })
    const submit = foreign.listeners.submit
    if (!submit) throw new Error('missing submit')
    submit.call(foreign, { preventDefault() { prevented = true } })
    expect(prevented).toBe(false)
  })
})
