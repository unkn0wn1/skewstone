// A GUI write registration bypasses the shared op when the token run records a
// content change (runInChange) and the GUI handler does not. Snapshot rows are
// recorded by invoke() for both surfaces, so they are not in this scan.
// The audited list only shrinks. An empty list means no GUI write bypasses.
import { describe, expect, it } from 'vitest'
import * as Gateway from '../server/services/agent/gateway'
import { allRegisteredOperations } from '../server/services/agent/operations'
import { buildPageBrief } from '../server/services/page-brief'

const AUDITED_BYPASSES = ['build_page_brief', 'create_page'] as const

const pool = new Map<string, Function>()
for (const [name, value] of Object.entries(Gateway)) {
  if (typeof value === 'function') pool.set(name, value)
}
pool.set('buildPageBrief', buildPageBrief)

function callees(src: string): string[] {
  // Vitest compiles `fn()` to `(0, import_x.fn)(`. Match the name wherever it stands as a word.
  const found: string[] = []
  for (const name of pool.keys()) {
    if (new RegExp(`\\b${name}\\b`).test(src)) found.push(name)
  }
  return found
}

type Reach = 'yes' | 'fork' | 'no'

function reaches(fn: Function, depth: number, seen: Set<Function>): Reach {
  if (depth > 4 || seen.has(fn)) return 'no'
  const src = fn.toString()
  if (src.includes('runInChange')) return /if\s*\(\s*agent\s*\)/.test(src) ? 'fork' : 'yes'
  const next = new Set(seen)
  next.add(fn)
  let best: Reach = 'no'
  for (const name of callees(src)) {
    const inner = pool.get(name)
    if (!inner || inner === fn) continue
    const found = reaches(inner, depth + 1, next)
    if (found === 'fork') return 'fork'
    if (found === 'yes') best = 'yes'
  }
  return best
}

function guiBypasses(): string[] {
  const found: string[] = []
  for (const op of allRegisteredOperations()) {
    if (op.level === 'read' || !op.allowGui || !op.runGui) continue
    if (op.undo?.kind === 'exempt') continue
    const tokenRun = op.run.toString()
    if (tokenRun.includes('GUI-only') || tokenRun.includes('chat-only')) continue
    const token = reaches(op.run, 0, new Set())
    if (token === 'no') continue
    const gui = reaches(op.runGui, 0, new Set())
    if (gui !== 'yes') found.push(op.name)
  }
  return found.sort()
}

describe('GUI writes share the content-change op', () => {
  it('bypasses are exactly the audited set', () => {
    expect(guiBypasses()).toEqual([...AUDITED_BYPASSES].sort())
  })
})
