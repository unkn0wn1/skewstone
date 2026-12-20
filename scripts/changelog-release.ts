// Fold changes/unreleased/*.md into CHANGELOG.md when a release is cut.
//
//   npm run changelog:release -- 0.3.0
//   npm run changelog:release -- 0.3.0 --date 2026-12-14
//
// Each fragment is one changelog bullet. They are inserted under ## vX.Y.Z (date)
// in lexicographic filename order, then deleted. With no fragments, CHANGELOG.md
// is not written.
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { satisfiesCore } from '../shared/plugins/semver'

export const FRAGMENT_DIR = 'changes/unreleased'
const CHANGELOG = 'CHANGELOG.md'
const COMPOSE = 'deploy/docker-compose.yml'
const SKIP = new Set(['README.md'])
const COMPOSE_IMAGE = /ghcr\.io\/unkn0wn1\/skewstone:\d+\.\d+\.\d+/

export function compareFragmentNames(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

export function normalizeVersion(input: string): string {
  const version = input.trim().replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`version must be X.Y.Z, got ${input}`)
  return version
}

export function normalizeDate(input: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) throw new Error(`date must be YYYY-MM-DD, got ${input}`)
  return input
}

export function parseReleaseArgs(argv: readonly string[], today: string): { version: string; date: string } {
  let version = ''
  let date = today
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--date') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('--date needs YYYY-MM-DD')
      date = value
      i++
      continue
    }
    if (arg.startsWith('--date=')) {
      date = arg.slice('--date='.length)
      continue
    }
    if (arg.startsWith('--')) throw new Error(`unknown argument ${arg}`)
    if (version) throw new Error(`unexpected argument ${arg}`)
    version = arg
  }
  if (!version) throw new Error('usage: npm run changelog:release -- X.Y.Z [--date YYYY-MM-DD]')
  return { version: normalizeVersion(version), date: normalizeDate(date) }
}

/** Fragment filenames in the order a release will fold them. */
export function listFragments(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md') && !SKIP.has(name))
    .sort(compareFragmentNames)
}

export function versionHeading(version: string, date: string): string {
  return `## v${version} (${date})`
}

/**
 * Insert `bodies` (already in fold order) as a new version section between
 * ## Unreleased and the previous version. An empty list returns `markdown`.
 */
export function foldChangelog(markdown: string, bodies: readonly string[], version: string, date: string): string {
  if (bodies.length === 0) return markdown
  const heading = versionHeading(version, date)
  if (markdown.split('\n').includes(heading)) throw new Error(`CHANGELOG.md already has ${heading}`)
  const marker = '## Unreleased\n'
  const unreleased = markdown.indexOf(marker)
  if (unreleased < 0) throw new Error('CHANGELOG.md has no ## Unreleased heading')
  const next = markdown.indexOf('\n## ', unreleased + marker.length)
  if (next < 0) throw new Error('CHANGELOG.md has no version heading after ## Unreleased')
  // `next` is the newline that opens the previous version. Keep it, so the new
  // section sits in front with a blank line above the heading and below the bullets.
  const section = `\n${heading}\n\n${bodies.join('\n')}\n`
  return markdown.slice(0, next) + section + markdown.slice(next)
}

/** Pin the default Compose image to this release. Image tags have no leading v. */
export function pinComposeImage(root: string, version: string): boolean {
  const path = join(root, COMPOSE)
  if (!existsSync(path)) return false
  const original = readFileSync(path, 'utf8')
  if (!COMPOSE_IMAGE.test(original)) throw new Error(`${COMPOSE} has no ghcr.io/unkn0wn1/skewstone:X.Y.Z default`)
  const next = original.replace(COMPOSE_IMAGE, `ghcr.io/unkn0wn1/skewstone:${version}`)
  if (next === original) return false
  writeFileSync(path, next)
  return true
}

export function releaseChangelog(root: string, version: string, date: string): { files: string[]; changed: boolean } {
  const changelogPath = join(root, CHANGELOG)
  const dir = join(root, FRAGMENT_DIR)
  if (!existsSync(changelogPath)) throw new Error(`missing ${changelogPath}`)
  if (!existsSync(dir)) throw new Error(`missing ${dir}`)
  const names = listFragments(dir)
  if (names.length === 0) return { files: [], changed: false }
  const bodies = names.map((name) => {
    const body = readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n').trim()
    if (!body) throw new Error(`${name} is empty`)
    if (!body.startsWith('- ')) throw new Error(`${name} must be a changelog bullet starting with "- "`)
    return body
  })
  const original = readFileSync(changelogPath, 'utf8')
  writeFileSync(changelogPath, foldChangelog(original, bodies, version, date))
  for (const name of names) unlinkSync(join(dir, name))
  return { files: names, changed: true }
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10)
}

const OFFICIAL_PLUGINS = 'plugins/official'

/**
 * Official plugin ids whose `sitebuilder` range rejects `version`.
 * Missing `plugins/official` is not a problem: changelog-release tests run in a temp folder.
 */
export function officialPluginsRejecting(root: string, version: string): { id: string; range: string }[] {
  const dir = join(root, OFFICIAL_PLUGINS)
  if (!existsSync(dir)) return []
  const rejected: { id: string; range: string }[] = []
  for (const name of readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()) {
    const manifestPath = join(dir, name, 'plugin.json')
    if (!existsSync(manifestPath)) throw new Error(`${OFFICIAL_PLUGINS}/${name} has no plugin.json`)
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as { id?: unknown; sitebuilder?: unknown }
    const id = typeof raw.id === 'string' ? raw.id : name
    const range = typeof raw.sitebuilder === 'string' ? raw.sitebuilder : ''
    if (!satisfiesCore(range, version)) rejected.push({ id, range })
  }
  return rejected
}

export function refuseIncompatibleOfficialPlugins(root: string, version: string): void {
  const rejected = officialPluginsRejecting(root, version)
  if (rejected.length === 0) return
  const lines = rejected.map((plugin) => `- ${plugin.id}: range "${plugin.range}" rejects ${version}`)
  throw new Error(`Official plugins do not support ${version}:\n${lines.join('\n')}\nWiden each official plugin's sitebuilder range and bump its version before releasing.`)
}

function main(): void {
  const { version, date } = parseReleaseArgs(process.argv.slice(2), utcToday())
  refuseIncompatibleOfficialPlugins(process.cwd(), version)
  const result = releaseChangelog(process.cwd(), version, date)
  if (!result.changed) {
    console.log(`no fragments in ${FRAGMENT_DIR}; CHANGELOG.md unchanged`)
  } else {
    console.log(`folded ${result.files.map((name) => `${FRAGMENT_DIR}/${name}`).join(', ')} into ${versionHeading(version, date)}`)
  }
  if (pinComposeImage(process.cwd(), version)) {
    console.log(`pinned ${COMPOSE} to ghcr.io/unkn0wn1/skewstone:${version}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  }
}
