// Which settings a template may name. Endpoint addresses stay out: they are not drawn.
import { compileObjectSchema, type CompiledField, type CompiledSchema } from './schema-subset'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Settings fields a template may print. Skips endpoint addresses, which stay strings in `compiled.fields`. */
export function templateFieldsFrom(raw: unknown, compiled: CompiledSchema): CompiledField[] {
  if (!isRecord(raw) || !isRecord(raw.fields)) return []
  const fields = raw.fields
  return compiled.fields.filter((field) => {
    const node = fields[field.name]
    return isRecord(node) && node.type !== 'endpoint'
  })
}

/** Top-level settings the template may name. An endpoint address is not one of them. */
export function settingTemplateFields(raw: unknown): CompiledField[] {
  if (!isRecord(raw)) return []
  return templateFieldsFrom(raw, compileObjectSchema(raw, { path: 'settings', mode: 'settings' }))
}
