// CI guard: server/ and shared/ must not import from app/ (or ~/ / #app aliases).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Module specifier that reaches into app/ via relative climb or app aliases. */
const APP_SPEC = String.raw`(?:(?:\.\./)+app\/|~\/|#app(?:\/|$)|@@\/|@\/)`

/**
 * Match the specifier in every import form: `from '…'`, side-effect `import '…'`,
 * and dynamic `import('…')`.
 */
export const FORBIDDEN_APP_IMPORT = new RegExp(
  String.raw`(?:from\s+|import\s*\(\s*|^\s*import\s+)['"]${APP_SPEC}`,
  'm',
)

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.(ts|js|mjs|cjs)$/.test(name)) out.push(full)
  }
  return out
}

function offendersIn(roots: string[]): string[] {
  const offenders: string[] = []
  for (const root of roots) {
    for (const file of walk(root)) {
      const src = readFileSync(file, 'utf8')
      if (!FORBIDDEN_APP_IMPORT.test(src)) continue
      const rel = relative(process.cwd(), file).replaceAll('\\', '/')
      for (const line of src.split('\n')) {
        if (FORBIDDEN_APP_IMPORT.test(line)) offenders.push(`${rel}: ${line.trim()}`)
      }
    }
  }
  return offenders
}

describe('forbidden app-import matcher', () => {
  it.each([
    ["from relative", "import { x } from '../../../app/utils/block-fields'"],
    ["from tilde", "import { x } from '~/utils/block-fields'"],
    ["from #app", "import { x } from '#app/utils/block-fields'"],
    ["from @@/", "import { x } from '@@/app/utils/x'"],
    ["from @/", "import { x } from '@/utils/x'"],
    ["side-effect relative", "import '../../../app/utils/block-fields'"],
    ["side-effect tilde", "import '~/utils/block-fields'"],
    ["dynamic relative", "const m = await import('../../../app/utils/block-fields')"],
    ["dynamic tilde", "void import('~/utils/x')"],
    ["dynamic #app", "import('#app/composables/x')"],
  ] as const)('flags %s', (_label, src) => {
    expect(FORBIDDEN_APP_IMPORT.test(src)).toBe(true)
  })

  it.each([
    ["shared alias", "import { describeProps } from '#shared/blocks/fields'"],
    ["relative shared", "import { x } from '../../../shared/blocks/fields'"],
    ["vue in shared plugins", "import { h } from 'vue'"],
    ["unrelated import", "import { join } from 'node:path'"],
    ["side-effect shared", "import '#shared/blocks/fields'"],
  ] as const)('allows %s', (_label, src) => {
    expect(FORBIDDEN_APP_IMPORT.test(src)).toBe(false)
  })
})

describe('server and shared must not import app/', () => {
  it('no server/ or shared/ file imports from app/, ~/, #app, @@/, or @/', () => {
    const roots = [join(process.cwd(), 'server'), join(process.cwd(), 'shared')]
    expect(offendersIn(roots), offendersIn(roots).join('\n')).toEqual([])
  })

  it('shared/blocks/fields.ts imports nothing from vue or #app', () => {
    const src = readFileSync(join(process.cwd(), 'shared/blocks/fields.ts'), 'utf8')
    expect(src).not.toMatch(/from\s+['"]vue['"]/)
    expect(src).not.toMatch(/from\s+['"]#app(?:\/|$)/)
    expect(src).not.toMatch(/import\s*\(\s*['"]vue['"]/)
    expect(src).not.toMatch(/import\s*\(\s*['"]#app(?:\/|$)/)
  })
})
