// MCP tool inputs are snake_case (including nested objects). Stored JSON and GUI bodies stay camelCase.
// Wrap a camelCase zod object so JSON Schema / parse accept snake_case, then map keys back for run().
import { z } from 'zod'

export function camelToSnakeKey(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
}

export function snakeToCamelKey(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())
}

/** Recursively rename plain-object keys. Arrays are walked; Date/other prototypes left alone. */
export function mapKeysDeep(value: unknown, mapKey: (k: string) => string): unknown {
  if (Array.isArray(value)) return value.map((v) => mapKeysDeep(v, mapKey))
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [mapKey(k), mapKeysDeep(v, mapKey)]),
    )
  }
  return value
}

/**
 * Rebuild a camelCase zod schema as snake_case for MCP `input`, transforming the parsed
 * value back to camelCase so service code is unchanged. Leaf schemas (and their `.meta`)
 * are reused. Records and primitives are left as-is. Unions are walked so each option's
 * object keys are renamed.
 */
function keepMeta<T extends z.ZodType>(source: z.ZodType, next: T): T {
  const meta = typeof source.meta === 'function' ? source.meta() : undefined
  if (meta && typeof meta === 'object' && Object.keys(meta).length) return next.meta(meta) as T
  return next
}

export function mcpSnakeSchema<Out>(schema: z.ZodType<Out>): z.ZodType<Out> {
  const def = (schema as { def?: { type: string; innerType?: z.ZodType; element?: z.ZodType; out?: z.ZodType; options?: z.ZodType[]; defaultValue?: unknown } }).def
  if (!def) return schema

  switch (def.type) {
    case 'object': {
      const shape = (schema as unknown as z.ZodObject).shape as Record<string, z.ZodType>
      const next: Record<string, z.ZodType> = {}
      for (const [k, v] of Object.entries(shape)) {
        next[camelToSnakeKey(k)] = mcpSnakeSchema(v)
      }
      return keepMeta(schema, z.object(next).strict().transform((out) => mapKeysDeep(out, snakeToCamelKey) as Out) as unknown as z.ZodType<Out>)
    }
    case 'optional':
      return keepMeta(schema, mcpSnakeSchema(def.innerType!).optional() as z.ZodType<Out>)
    case 'nullable':
      return keepMeta(schema, mcpSnakeSchema(def.innerType!).nullable() as z.ZodType<Out>)
    case 'default': {
      const inner = mcpSnakeSchema(def.innerType!)
      const raw = typeof def.defaultValue === 'function' ? (def.defaultValue as () => unknown)() : def.defaultValue
      return keepMeta(schema, (inner as z.ZodTypeAny).default(mapKeysDeep(raw, camelToSnakeKey)) as z.ZodType<Out>)
    }
    case 'array':
      return keepMeta(schema, z.array(mcpSnakeSchema(def.element!)) as unknown as z.ZodType<Out>)
    case 'union': {
      if (!def.options?.length) return schema
      // Rebuilding an array drops .min()/.max(). Array options here have no object keys to rename.
      const options = def.options.map((option) => ((option as { def?: { type?: string } }).def?.type === 'array' ? option : mcpSnakeSchema(option)))
      return z.union(options) as unknown as z.ZodType<Out>
    }
    case 'pipe':
      // e.g. z.preprocess → object: expose the object side as snake_case.
      return def.out ? mcpSnakeSchema(def.out as z.ZodType<Out>) : schema
    default:
      return schema
  }
}
