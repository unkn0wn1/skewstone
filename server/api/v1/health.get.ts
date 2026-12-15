// Liveness only, no details. See docs/16-operations.md#monitoring.
import { defineEventHandler } from 'h3'

export default defineEventHandler(() => ({ ok: true }))
