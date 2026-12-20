import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('bundled Caddyfile', () => {
  it('lists the public site and the builder, and does not require PREVIEW_HOST', () => {
    const caddy = readFileSync(join(root, 'deploy/Caddyfile'), 'utf8')
    expect(caddy).toContain('{$PUBLIC_HOST}, {$BUILDER_HOST}')
    expect(caddy).not.toMatch(/\{\$PREVIEW_HOST\}/)
  })
})
