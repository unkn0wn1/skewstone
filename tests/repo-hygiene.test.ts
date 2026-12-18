import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const hypervisor = 'Prox' + 'mox'
const guide = 'docs-site/guide/hosting.md'

const needles: { name: string; re: RegExp }[] = [
  { name: 'container exec', re: new RegExp(['pct', 'exec'].join(' ')) },
  { name: 'container push', re: new RegExp(['pct', 'push'].join(' ')) },
  { name: 'container id', re: new RegExp('CT 1' + '\\d\\d') },
  { name: 'private tree', re: new RegExp(['/srv/', 'skewstone-internal'].join('')) },
  { name: 'public tree', re: new RegExp(['/srv/', 'skewstone-public'].join('')) },
  { name: 'hypervisor', re: new RegExp(hypervisor) },
]

function allowedFile(path: string): boolean {
  return path === 'CHANGELOG.md' || path === 'changes/released' || path.startsWith('changes/released/')
}

function allowedLine(path: string, line: string): boolean {
  return path === guide && line.includes(hypervisor) && line.includes('just a Linux host')
}

describe('repository hygiene', () => {
  it('keeps maintainer-environment details out of tracked files', () => {
    const listed = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    const hits: string[] = []
    let allowed = 0
    for (const path of listed.split('\0').filter(Boolean)) {
      if (allowedFile(path)) continue
      const text = readFileSync(join(root, path), 'utf8')
      const lines = text.split('\n')
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? ''
        if (allowedLine(path, line)) {
          allowed++
          continue
        }
        for (const needle of needles) {
          if (needle.re.test(line)) hits.push(`${path}:${i + 1}: ${needle.name}: ${line.trim()}`)
        }
      }
    }
    expect(allowed, 'one guide line may name the hypervisor as just a Linux host').toBe(1)
    expect(hits, hits.join('\n')).toEqual([])
  })
})
