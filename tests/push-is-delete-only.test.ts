import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repo = fileURLToPath(new URL('..', import.meta.url))
const script = join(repo, 'scripts/hooks/push-is-delete-only.sh')
const hook = join(repo, '.husky/_/pre-push')

const zero40 = '0'.repeat(40)
const zero64 = '0'.repeat(64)
const sha = 'a'.repeat(40)

function line(localRef: string, localSha: string, remoteSha = sha) {
  return `${localRef} ${localSha} refs/heads/x ${remoteSha}\n`
}

function classify(stdin: string) {
  return spawnSync(script, [], { input: stdin, encoding: 'utf8' })
}

describe('push-is-delete-only', () => {
  it('accepts one delete', () => {
    expect(classify(line('(delete)', zero40)).status).toBe(0)
  })

  it('accepts several deletes, sha-1 and sha-256', () => {
    const stdin = line('(delete)', zero40) + `(delete) ${zero64} refs/heads/b ${sha}\n`
    expect(classify(stdin).status).toBe(0)
  })

  it('rejects a mix of an update and a delete', () => {
    const stdin = line('refs/heads/main', sha) + line('(delete)', zero40)
    expect(classify(stdin).status).toBe(1)
  })

  it('rejects an update', () => {
    expect(classify(line('refs/heads/main', sha, 'b'.repeat(40))).status).toBe(1)
  })

  it('rejects empty stdin', () => {
    expect(classify('').status).toBe(1)
  })
})

describe('pre-push hook', () => {
  function runHook(stdin: string) {
    const bin = mkdtempSync(join(tmpdir(), 'sb-npm-'))
    writeFileSync(join(bin, 'npm'), '#!/bin/sh\nexit 99\n')
    chmodSync(join(bin, 'npm'), 0o755)
    const home = mkdtempSync(join(tmpdir(), 'sb-home-'))
    return spawnSync(hook, [], {
      input: stdin,
      encoding: 'utf8',
      cwd: repo,
      env: {
        ...process.env,
        HOME: home,
        XDG_CONFIG_HOME: home,
        HUSKY: '',
        PATH: `${bin}:${process.env.PATH}`,
      },
    })
  }

  it('returns immediately when every ref is a delete', () => {
    const r = runHook(line('(delete)', zero40))
    expect(r.status, r.stderr).toBe(0)
  })

  it('starts the checks when a ref is an update', () => {
    const r = runHook(line('refs/heads/main', sha))
    expect(r.status, r.stderr).toBe(99)
  })
})
