import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('published Compose image', () => {
  it('defaults to the GHCR image for this package version and does not build', () => {
    const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version as string
    const compose = readFileSync(join(root, 'deploy/docker-compose.yml'), 'utf8')
    const override = readFileSync(join(root, 'deploy/docker-compose.build.yml'), 'utf8')

    expect(compose).toContain(`\${SITEBUILDER_IMAGE:-ghcr.io/unkn0wn1/skewstone:${version}}`)
    expect(compose).toContain('pull_policy: missing')
    expect(compose).not.toMatch(/^\s+build:/m)
    expect(override).toContain('dockerfile: deploy/Dockerfile')
    expect(override).toContain('pull_policy: build')
  })
})
