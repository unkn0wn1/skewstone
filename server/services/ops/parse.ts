import { z } from 'zod'
import { allowedKeysAt } from '../../../shared/issues'
import { AppError } from '../errors'

export function zodToApp(error: z.ZodError, name: string, schema?: z.ZodType): AppError {
  const fields = error.issues.map((issue) => {
    const keys = issue.code === 'unrecognized_keys' ? issue.keys : []
    const path = [...issue.path.map(String), ...(keys.length === 1 ? [keys[0]!] : [])].join('.') || '(input)'
    let message = issue.message
    if (issue.code === 'unrecognized_keys') {
      const allowed = schema ? allowedKeysAt(schema, issue.path, issue.input) : null
      message = allowed?.length ? `${issue.message} Allowed: ${allowed.join(', ')}.` : `${issue.message}. Check the field names in the ${name} input schema.`
    }
    return { path, message }
  })
  return new AppError('validation_failed', `The input to ${name} is not valid: ${fields.map((field) => `${field.path}: ${field.message}`).join('; ')}`, fields)
}

export function parseInput<I>(op: { name: string; input: z.ZodType<I> }, raw: unknown): I {
  const parsed = op.input.safeParse(raw ?? {})
  if (!parsed.success) throw zodToApp(parsed.error, op.name, op.input)
  return parsed.data
}
