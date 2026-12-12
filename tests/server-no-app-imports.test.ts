// CI guard: server/ must not import from app/ (or ~/ / #app aliases).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(process.cwd(), 'server')

/** Matches relative climbs into app/, and Nuxt/Vite app aliases. */
const FORBIDDEN =
  /from\s+['"](?:(?:\.\.\/)+app\/|~\/|#app(?:\/|$)|@@\/|@\/)/

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.(ts|js|mjs|cjs)$/.test(name)) out.push(full)
  }
  return out
}

describe('server must not import app/', () => {
  it('no server file imports from app/, ~/, #app, @@/, or @/', () => {
    const offenders: string[] = []
    for (const file of walk(ROOT)) {
      const src = readFileSync(file, 'utf8')
      if (!FORBIDDEN.test(src)) continue
      const rel = relative(process.cwd(), file).replaceAll('\\', '/')
      for (const line of src.split('\n')) {
        if (FORBIDDEN.test(line)) offenders.push(`${rel}: ${line.trim()}`)
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([])
  })
})
