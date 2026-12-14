// Kit photos are resolved from the app root. The working directory is only the last candidate.
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { appRoot, appRootFrom, resolveAppRoot } from '../shared/app-root'
import { appVersion } from '../server/utils/backup-scope'

const previousEnv = process.env.SITEBUILDER_APP_ROOT
const repo = join(dirname(fileURLToPath(import.meta.url)), '..')

afterEach(() => {
  if (previousEnv === undefined) delete process.env.SITEBUILDER_APP_ROOT
  else process.env.SITEBUILDER_APP_ROOT = previousEnv
})

describe('app root', () => {
  it('walks up from a Nitro-style bundle path and ignores the working directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'sb-app-root-'))
    mkdirSync(join(root, 'scripts/demo-media'), { recursive: true })
    const bundle = join(root, '.output/server')
    mkdirSync(bundle, { recursive: true })
    const away = mkdtempSync(join(tmpdir(), 'sb-cwd-'))
    const previous = process.cwd()
    process.chdir(away)
    try {
      expect(appRootFrom(bundle)).toBe(root)
      expect(appRootFrom(join(bundle, 'chunks/nitro'))).toBe(root)
      expect(appRoot()).toBe(repo)
      expect(appRoot()).not.toBe(away)
    } finally {
      process.chdir(previous)
    }
  })

  it('uses /app when the bundle url is the nitro placeholder', () => {
    const image = mkdtempSync(join(tmpdir(), 'sb-image-root-'))
    mkdirSync(join(image, 'scripts/demo-media'), { recursive: true })
    const checkout = mkdtempSync(join(tmpdir(), 'sb-checkout-root-'))
    const bundle = join(checkout, '.output/server')
    mkdirSync(join(checkout, 'scripts/demo-media'), { recursive: true })
    mkdirSync(bundle, { recursive: true })
    expect(resolveAppRoot('/', undefined, image)).toBe(image)
    expect(resolveAppRoot(bundle, undefined, image)).toBe(checkout)
    expect(resolveAppRoot('/', image, '/missing')).toBe(image)
  })

  it('uses the checkout when the bundle url and /app both miss the photos', () => {
    const checkout = mkdtempSync(join(tmpdir(), 'sb-checkout-cwd-'))
    mkdirSync(join(checkout, 'scripts/demo-media'), { recursive: true })
    const away = mkdtempSync(join(tmpdir(), 'sb-cwd-empty-'))
    const image = mkdtempSync(join(tmpdir(), 'sb-image-empty-'))
    expect(resolveAppRoot('/', undefined, image, checkout)).toBe(checkout)
    expect(() => resolveAppRoot('/', undefined, image, away)).toThrow(/scripts\/demo-media/)
    const imageWith = mkdtempSync(join(tmpdir(), 'sb-image-wins-'))
    mkdirSync(join(imageWith, 'scripts/demo-media'), { recursive: true })
    expect(resolveAppRoot('/', undefined, imageWith, checkout)).toBe(imageWith)
  })

  it('uses SITEBUILDER_APP_ROOT when it contains the demo photos', () => {
    const root = mkdtempSync(join(tmpdir(), 'sb-app-root-env-'))
    mkdirSync(join(root, 'scripts/demo-media'), { recursive: true })
    process.env.SITEBUILDER_APP_ROOT = root
    expect(appRoot()).toBe(root)
  })

  it('refuses a SITEBUILDER_APP_ROOT that has no demo photos', () => {
    const root = mkdtempSync(join(tmpdir(), 'sb-app-root-bad-'))
    process.env.SITEBUILDER_APP_ROOT = root
    expect(() => appRoot()).toThrow(/scripts\/demo-media/)
  })

  it('reads package.json from the app root when the working directory is elsewhere', () => {
    const away = mkdtempSync(join(tmpdir(), 'sb-cwd-version-'))
    const previous = process.cwd()
    const packageVersion = process.env.npm_package_version
    delete process.env.npm_package_version
    process.chdir(away)
    try {
      const expected = JSON.parse(readFileSync(join(appRoot(), 'package.json'), 'utf8')).version
      expect(appVersion()).toBe(expected)
    } finally {
      process.chdir(previous)
      if (packageVersion === undefined) delete process.env.npm_package_version
      else process.env.npm_package_version = packageVersion
    }
  })

  it('kit, plugin and version lookups do not read the working directory themselves', () => {
    const files = [
      'server/services/kits/apply.ts',
      'server/services/kits/read.ts',
      'server/utils/backup-scope.ts',
      'server/services/install.ts',
      'server/db/migrations-fs.ts',
      'shared/plugins/semver.ts',
    ]
    for (const file of files) {
      const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
      expect(src, file).not.toMatch(/process\.cwd\s*\(/)
    }
    const root = readFileSync(new URL('../shared/app-root.ts', import.meta.url), 'utf8')
    expect(root.match(/process\.cwd\s*\(/g)).toEqual(['process.cwd('])
    expect(root.indexOf('hasMarker(imageRoot)')).toBeLessThan(root.indexOf('hasMarker(cwd)'))
  })
})
