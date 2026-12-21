// The pool starts the plugin check when it opens a site. Wait for that check before a route reads the registry.
// This file stays separate from 01.site.ts so that middleware can stay synchronous.
import { defineEventHandler } from 'h3'

export default defineEventHandler(async (event) => {
  const ready = (event.context.site as { pluginsReady?: Promise<void> | null } | undefined)?.pluginsReady
  if (ready) await ready
})
