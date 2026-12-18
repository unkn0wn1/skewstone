// The version a release was rendered with: package.json, plus the build commit when this process has one.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { appRoot } from '../../shared/app-root'

const COMMIT = /^[0-9a-f]{7,40}$/i

let packageVersion: string | null = null
let gitCommit: string | null | undefined

function packageJsonVersion(): string {
  if (packageVersion) return packageVersion
  try {
    const version = JSON.parse(readFileSync(join(appRoot(), 'package.json'), 'utf8')).version
    packageVersion = typeof version === 'string' && version ? version : 'unknown'
  } catch {
    packageVersion = 'unknown'
  }
  return packageVersion
}

function commitFromGit(): string | null {
  if (gitCommit !== undefined) return gitCommit
  try {
    const sha = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: appRoot(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).trim()
    gitCommit = COMMIT.test(sha) ? sha.toLowerCase() : null
  } catch {
    gitCommit = null
  }
  return gitCommit
}

/**
 * package.json version, plus `+` and the build commit when one is available.
 * SITEBUILDER_BUILD_COMMIT wins. A value that is set but not 7–40 hex characters is ignored, and git is not
 * consulted, so a bad value cannot change the stamp between starts.
 */
export function runningAppVersion(): string {
  const version = packageJsonVersion()
  const fromEnv = process.env.SITEBUILDER_BUILD_COMMIT?.trim() ?? ''
  if (fromEnv) return COMMIT.test(fromEnv) ? `${version}+${fromEnv.toLowerCase()}` : version
  const commit = commitFromGit()
  return commit ? `${version}+${commit}` : version
}
