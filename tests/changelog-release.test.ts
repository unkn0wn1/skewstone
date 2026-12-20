import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { listFragments, pinComposeImage } from '../scripts/changelog-release'
import { coreRangeFor } from '../shared/plugins/semver'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const fragmentDir = 'changes/unreleased'
const tsx = join(repo, 'node_modules/.bin/tsx')
const script = join(repo, 'scripts/changelog-release.ts')

const CHANGELOG = `# Changelog

## Unreleased

Changes since the last release are one file each in changes/unreleased/.

## v0.1.0 (2026-01-01)

- **Old.** Already shipped.
`

function run(cwd: string, args: string[]): string {
  return execFileSync(tsx, [script, ...args], { cwd, encoding: 'utf8' })
}

function scaffold(fragments: Record<string, string>): string {
  const dir = join(tmpdir(), `changelog-release-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const folder = join(dir, fragmentDir)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(dir, 'CHANGELOG.md'), CHANGELOG)
  writeFileSync(join(folder, '.gitkeep'), '')
  for (const [name, body] of Object.entries(fragments)) writeFileSync(join(folder, name), body)
  return dir
}

function withDir(fragments: Record<string, string>, check: (dir: string) => void): void {
  const dir = scaffold(fragments)
  try {
    check(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('changelog-release', () => {
  it('folds two fragments under the version heading, filename order, then deletes them', () => {
    withDir(
      {
        'm-zeta.md': '- **Zeta.** Folded second.\n',
        'm-alpha.md': '- **Alpha.** Folded first.\n',
      },
      (dir) => {
        const changelog = join(dir, 'CHANGELOG.md')
        const out = run(dir, ['1.2.3', '--date', '2026-12-14'])
        const folded = readFileSync(changelog, 'utf8')

        expect(out).toContain('folded changes/unreleased/m-alpha.md, changes/unreleased/m-zeta.md into ## v1.2.3 (2026-12-14)')
        expect(folded).toContain(`## v1.2.3 (2026-12-14)

- **Alpha.** Folded first.
- **Zeta.** Folded second.

## v0.1.0 (2026-01-01)`)
        expect(folded.indexOf('**Alpha.**')).toBeLessThan(folded.indexOf('**Zeta.**'))
        expect(folded).toContain('- **Old.** Already shipped.')
        expect(existsSync(join(dir, fragmentDir, 'm-alpha.md'))).toBe(false)
        expect(existsSync(join(dir, fragmentDir, 'm-zeta.md'))).toBe(false)
        expect(existsSync(join(dir, fragmentDir, '.gitkeep'))).toBe(true)

        const again = run(dir, ['v1.2.3', '--date', '2026-12-14'])
        expect(again).toContain('CHANGELOG.md unchanged')
        expect(readFileSync(changelog, 'utf8')).toBe(folded)
        expect(folded.split('\n').filter((line) => line.startsWith('## v1.2.3'))).toEqual(['## v1.2.3 (2026-12-14)'])
      },
    )
  })

  it('is idempotent when there are no fragments', () => {
    withDir({}, (dir) => {
      const changelog = join(dir, 'CHANGELOG.md')
      const before = readFileSync(changelog, 'utf8')
      const mtime = statSync(changelog).mtimeMs

      const first = run(dir, ['9.9.9', '--date', '2026-12-14'])
      const second = run(dir, ['9.9.9', '--date', '2026-12-14'])

      expect(first).toContain('no fragments in changes/unreleased; CHANGELOG.md unchanged')
      expect(second).toBe(first)
      expect(readFileSync(changelog, 'utf8')).toBe(before)
      expect(statSync(changelog).mtimeMs).toBe(mtime)
      expect(before.includes('## v9.9.9')).toBe(false)
    })
  })

  it('pins the Compose default image to the release version', () => {
    withDir({}, (dir) => {
      mkdirSync(join(dir, 'deploy'), { recursive: true })
      writeFileSync(
        join(dir, 'deploy/docker-compose.yml'),
        '    image: ${SITEBUILDER_IMAGE:-ghcr.io/unkn0wn1/skewstone:0.3.1}\n',
      )
      expect(pinComposeImage(dir, '0.4.0')).toBe(true)
      expect(readFileSync(join(dir, 'deploy/docker-compose.yml'), 'utf8')).toContain(
        'ghcr.io/unkn0wn1/skewstone:0.4.0',
      )
      expect(pinComposeImage(dir, '0.4.0')).toBe(false)
    })
  })

  it('refuses to fold a release that an official plugin rejects', () => {
    withDir({ 'note.md': '- **Note.** Still unreleased.\n' }, (dir) => {
      const pluginDir = join(dir, 'plugins/official/old-range')
      mkdirSync(pluginDir, { recursive: true })
      writeFileSync(join(pluginDir, 'plugin.json'), JSON.stringify({ id: 'old-range', sitebuilder: '>=0.1.0 <0.4.0' }))
      const refused = spawnSync(tsx, [script, '0.4.0', '--date', '2026-12-14'], { cwd: dir, encoding: 'utf8' })
      expect(refused.status).toBe(1)
      expect(refused.stderr).toContain('old-range: range ">=0.1.0 <0.4.0" rejects 0.4.0')
      expect(refused.stderr).toContain('Widen each official plugin')
      expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toBe(CHANGELOG)
      expect(existsSync(join(dir, fragmentDir, 'note.md'))).toBe(true)
    })
  })

  it('folds a release that every official plugin accepts', () => {
    withDir({ 'note.md': '- **Note.** Folded after the range check.\n' }, (dir) => {
      const pluginDir = join(dir, 'plugins/official/wide-range')
      mkdirSync(pluginDir, { recursive: true })
      writeFileSync(join(pluginDir, 'plugin.json'), JSON.stringify({ id: 'wide-range', sitebuilder: coreRangeFor('0.1.0', '0.4.0') }))
      const out = run(dir, ['0.4.0', '--date', '2026-12-14'])
      expect(out).toContain('folded changes/unreleased/note.md into ## v0.4.0 (2026-12-14)')
    })
  })

  it('keeps shipped notes in CHANGELOG.md and unreleased notes in fragments', () => {
    const changelog = readFileSync(join(repo, 'CHANGELOG.md'), 'utf8')
    const start = changelog.indexOf('## Unreleased\n')
    const end = changelog.indexOf('\n## ', start + 1)
    const section = changelog.slice(start, end)
    expect(section).toContain('changes/unreleased')
    expect(section.split('\n').some((line) => line.startsWith('- '))).toBe(false)

    for (const name of listFragments(join(repo, fragmentDir))) {
      const body = readFileSync(join(repo, fragmentDir, name), 'utf8').trim()
      expect(body.startsWith('- '), name).toBe(true)
    }
  })
})
