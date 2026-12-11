// CI guard: routes outside the permanent HTTP allowlist must be thin adapters
// (invoke only — no can()/requireCan(), no domain service imports).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(process.cwd(), 'server/api/v1')

const ALLOWLIST_FILES = new Set([
  'health.get.ts',
  'settings/mail/google/callback.get.ts',
  'ai/status.get.ts',
  'media/index.post.ts',
  'plugins/index.post.ts',
  '[...path].ts',
  'ALLOWLIST.md',
])

function isAllowlisted(rel: string): boolean {
  if (ALLOWLIST_FILES.has(rel)) return true
  if (rel.startsWith('auth/') || rel.startsWith('demo/') || rel.startsWith('preview/')) return true
  if (rel.startsWith('settings/ai/xai/')) return true
  if (rel.startsWith('ai/sessions/')) return true
  // Binary streaming only under media/[id]/
  if (rel === 'media/[id]/view.get.ts') return true
  if (rel.startsWith('media/[id]/files/')) return true
  return false
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (name.endsWith('.ts')) out.push(full)
  }
  return out
}

const SERVICE_IMPORT = /from\s+['"][^'"]*\/services\/(?!agent\/operations(?:['"]|$))[^'"]*['"]/
const CAN_CALL = /\b(?:can|requireCan)\s*\(/

describe('api/v1 thin adapters', () => {
  it('ALLOWLIST.md exists and documents the permanent HTTP surface', () => {
    const md = readFileSync(join(ROOT, 'ALLOWLIST.md'), 'utf8')
    expect(md).toContain('Permanent HTTP allowlist')
    expect(md).toContain('auth/**')
    expect(md).toContain('ai/sessions/**')
  })

  it('non-allowlisted routes do not import domain services or call can()/requireCan()', () => {
    const offenders: string[] = []
    for (const file of walk(ROOT)) {
      const rel = relative(ROOT, file).replaceAll('\\', '/')
      if (isAllowlisted(rel)) continue
      const src = readFileSync(file, 'utf8')
      if (SERVICE_IMPORT.test(src) || CAN_CALL.test(src)) {
        offenders.push(rel)
      }
      // Must go through invoke for builder mutations/reads.
      if (!src.includes('invoke(') && rel !== 'ALLOWLIST.md') {
        offenders.push(`${rel} (missing invoke)`)
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([])
  })

  it('allowlisted multipart upload/install still invoke registry ops', () => {
    expect(readFileSync(join(ROOT, 'media/index.post.ts'), 'utf8')).toContain("'upload_media'")
    expect(readFileSync(join(ROOT, 'plugins/index.post.ts'), 'utf8')).toContain("'install_plugin_archive'")
  })
})
