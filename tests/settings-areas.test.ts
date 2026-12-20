import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../app/utils/settings-areas.ts'), 'utf8')

describe('settings areas', () => {
  it('gives the two publishing screens distinct names', () => {
    expect(source).not.toMatch(/label: 'Publishing'/)
    expect(source).toContain("to: '/settings/workflow', label: 'Who can publish'")
    expect(source).toContain("to: '/settings/publishing', label: 'Releases'")
  })
})
