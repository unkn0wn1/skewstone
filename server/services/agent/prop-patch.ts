// Apply a nested prop edit onto a copy of the current props. The caller then validates that copy
// the same way a full edit_component is validated, and saves only the top-level keys that differ.
import type { z } from 'zod'
import { cloneDraft, sameDraft } from '../../../shared/clone'
import { allowedKeysAt } from '../../../shared/issues'
import { AppError } from '../errors'

export interface PropPatch {
  props?: Record<string, unknown>
  set?: Record<string, unknown>
  unset?: string[]
}

function refuse(path: string, message: string): never {
  throw new AppError('validation_failed', message, [{ path, message }])
}

/** Dotted (`cards.1.title`) or JSON pointer (`/cards/1/title`). */
export function parsePropPath(raw: string): string[] {
  const path = raw.trim()
  if (!path || path === '/') refuse(raw || '(path)', 'Give a field path such as cards.1.title or /cards/1/title.')
  const segs = path.startsWith('/') ? path.slice(1).split('/').map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~')) : path.split('.')
  if (!segs.length || segs.some((seg) => seg.length === 0)) refuse(path, `${path} is not a field path.`)
  if (segs.length > 12) refuse(path, `${path} is too deep.`)
  return segs
}

function isCss(segs: string[]): boolean {
  return segs.length === 1 && segs[0] === 'css'
}

function allowedLine(schema: z.ZodType | undefined, parent: string[], value: unknown): string {
  if (!schema) return ''
  const allowed = allowedKeysAt(schema, parent, value)
  return allowed?.length ? ` Allowed: ${allowed.join(', ')}.` : ''
}

function descend(node: unknown, segs: string[], label: string, schema: z.ZodType | undefined, write: (parent: unknown, seg: string) => void) {
  let current = node
  for (let i = 0; i < segs.length - 1; i++) {
    const seg = segs[i]!
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(seg)) refuse(label, `${label} is not a list index.`)
      const index = Number(seg)
      if (index >= current.length) refuse(label, `${label} is outside the list (it has ${current.length} ${current.length === 1 ? 'item' : 'items'}).`)
      current = current[index]
      continue
    }
    if (!current || typeof current !== 'object') refuse(label, `${label} cannot be changed.`)
    const rec = current as Record<string, unknown>
    const child = rec[seg]
    if (child == null || typeof child !== 'object') {
      const names = allowedLine(schema, segs.slice(0, i), rec)
      if (names && !allowedKeysAt(schema!, segs.slice(0, i), rec)!.includes(seg)) refuse(label, `${seg} is not a field.${names}`)
      refuse(label, `${segs.slice(0, i + 1).join('.')} is not set, so ${label} cannot be changed.${names}`)
    }
    current = child
  }
  const last = segs[segs.length - 1]!
  if (Array.isArray(current) && !/^\d+$/.test(last)) refuse(label, `${label} is not a list index.`)
  write(current, last)
}

/** The current props with `props`, `set` and `unset` applied. Does not check the result against the block schema. */
export function applyPropPatch(current: Record<string, unknown>, patch: PropPatch, schema?: z.ZodType): Record<string, unknown> {
  const setPaths = Object.keys(patch.set ?? {})
  const unsetPaths = patch.unset ?? []
  const cssInProps = Object.prototype.hasOwnProperty.call(patch.props ?? {}, 'css')
  const cssInSet = setPaths.some((path) => isCss(parsePropPath(path)))
  const cssInUnset = unsetPaths.some((path) => isCss(parsePropPath(path)))
  if (cssInProps || cssInSet || cssInUnset) {
    const path = cssInProps ? 'props.css' : cssInSet ? 'set' : 'unset'
    throw new AppError('validation_failed', 'Custom CSS is set with set_block_css, not as a section field.', [{ path, message: 'Use set_block_css.' }])
  }
  const next = cloneDraft(current)
  for (const [key, value] of Object.entries(patch.props ?? {})) next[key] = cloneDraft(value)
  for (const [path, value] of Object.entries(patch.set ?? {})) {
    descend(next, parsePropPath(path), path, schema, (parent, seg) => {
      if (Array.isArray(parent)) {
        const index = Number(seg)
        if (index >= parent.length) refuse(path, `${path} is outside the list (it has ${parent.length} ${parent.length === 1 ? 'item' : 'items'}).`)
        parent[index] = value
        return
      }
      if (!parent || typeof parent !== 'object') refuse(path, `${path} cannot be changed.`)
      ;(parent as Record<string, unknown>)[seg] = value
    })
  }
  for (const path of unsetPaths) {
    descend(next, parsePropPath(path), path, schema, (parent, seg) => {
      if (Array.isArray(parent)) {
        const index = Number(seg)
        if (index >= parent.length) refuse(path, `${path} is outside the list (it has ${parent.length} ${parent.length === 1 ? 'item' : 'items'}).`)
        parent.splice(index, 1)
        return
      }
      if (!parent || typeof parent !== 'object') refuse(path, `${path} cannot be changed.`)
      const rec = parent as Record<string, unknown>
      if (!Object.prototype.hasOwnProperty.call(rec, seg)) {
        const names = allowedLine(schema, parsePropPath(path).slice(0, -1), rec)
        if (names && schema && !allowedKeysAt(schema, parsePropPath(path).slice(0, -1), rec)?.includes(seg)) refuse(path, `${seg} is not a field.${names}`)
        refuse(path, `${path} is not set.${names}`)
      }
      delete rec[seg]
    })
  }
  return next
}

/** Top-level keys to send as update_props. Nested edits show up as the whole changed prop. */
export function topLevelPropUpdate(before: Record<string, unknown>, after: Record<string, unknown>): { props: Record<string, unknown>; unset: string[] } {
  const props: Record<string, unknown> = {}
  const unset: string[] = []
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const had = Object.prototype.hasOwnProperty.call(before, key)
    const has = Object.prototype.hasOwnProperty.call(after, key)
    if (had && !has) unset.push(key)
    else if (has && (!had || !sameDraft(before[key], after[key]))) props[key] = after[key]
  }
  return { props, unset }
}
