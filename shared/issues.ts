// One shape for validation problems, used by the API, the GUI and the AI. See docs/14-api.md#errors.
import type { z } from 'zod'

export interface FieldIssue {
  /** Dotted path, for example "blocks.2.props.heading". */
  path: string
  /** Plain English, safe to show to a person. */
  message: string
}

interface Zodish {
  def: {
    type: string
    innerType?: Zodish
    element?: Zodish
    options?: Zodish[]
    values?: unknown[]
    entries?: Record<string, string>
  }
  shape?: Record<string, Zodish>
}

function unwrap(schema: Zodish): Zodish {
  let current = schema
  while (current.def?.type === 'optional' || current.def?.type === 'default' || current.def?.type === 'nullable' || current.def?.type === 'prefault') {
    if (!current.def.innerType) break
    current = current.def.innerType
  }
  return current
}

function schemaAt(root: Zodish, path: PropertyKey[]): Zodish | null {
  let current: Zodish | undefined = root
  for (const seg of path) {
    if (!current) return null
    current = unwrap(current)
    if (current.def.type === 'object' && current.shape) {
      const next = current.shape[String(seg)]
      if (!next) return null
      current = next
      continue
    }
    if (current.def.type === 'array' && current.def.element && /^\d+$/.test(String(seg))) {
      current = current.def.element
      continue
    }
    return current
  }
  return current ? unwrap(current) : null
}

function literalValue(node: Zodish | undefined): unknown {
  if (!node) return undefined
  const inner = unwrap(node)
  return inner.def.type === 'literal' ? inner.def.values?.[0] : undefined
}

function objectKeys(node: Zodish, value?: unknown): string[] | null {
  const inner = unwrap(node)
  if (inner.def.type === 'object' && inner.shape) return Object.keys(inner.shape)
  if (inner.def.type !== 'union' || !inner.def.options?.length) return null
  const disc = value && typeof value === 'object' && 'type' in value ? (value as { type: unknown }).type : undefined
  if (disc !== undefined) {
    const match = inner.def.options.find((opt) => literalValue(unwrap(opt).shape?.type) === disc)
    if (match) return objectKeys(match)
  }
  const keys = new Set<string>()
  for (const opt of inner.def.options) {
    const found = objectKeys(opt)
    if (found) for (const key of found) keys.add(key)
  }
  return keys.size ? [...keys] : null
}

/** Keys of the object at `path`, when the schema can say. Used to name the fields a bad key was not among. */
export function allowedKeysAt(schema: z.ZodType, path: PropertyKey[], value?: unknown): string[] | null {
  const node = schemaAt(schema as unknown as Zodish, path)
  return node ? objectKeys(node, value) : null
}

function unrecognized(issue: z.ZodError['issues'][number]): { keys: string[]; input?: unknown } | null {
  if (issue.code !== 'unrecognized_keys') return null
  const extra = issue as { keys?: string[]; input?: unknown }
  return { keys: extra.keys ?? [], input: extra.input }
}

export function zodIssues(error: z.ZodError, prefix = '', schema?: z.ZodType): FieldIssue[] {
  return error.issues.map((issue) => {
    const extra = unrecognized(issue)
    const allowed = extra && schema ? allowedKeysAt(schema, issue.path, extra.input) : null
    const message = allowed?.length ? `${issue.message} Allowed: ${allowed.join(', ')}.` : issue.message
    const parts = [...issue.path.map(String), ...(extra?.keys.length === 1 ? [extra.keys[0]!] : [])]
    return {
      path: [prefix, ...parts].filter((p) => p !== '').join('.'),
      message,
    }
  })
}
