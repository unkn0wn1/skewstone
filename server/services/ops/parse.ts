import { z } from 'zod'
import { AppError } from '../errors'

export function zodToApp(error: z.ZodError, name: string): AppError {
  const fields = error.issues.map((issue) => ({
    path: issue.path.join('.') || '(input)',
    message: issue.code === 'unrecognized_keys' ? `${issue.message}. Check the field names in the ${name} input schema.` : issue.message,
  }))
  return new AppError('validation_failed', `The input to ${name} is not valid: ${fields.map((field) => `${field.path}: ${field.message}`).join('; ')}`, fields)
}

export function parseInput<I>(op: { name: string; input: z.ZodType<I> }, raw: unknown): I {
  const parsed = op.input.safeParse(raw ?? {})
  if (!parsed.success) throw zodToApp(parsed.error, op.name)
  return parsed.data
}
