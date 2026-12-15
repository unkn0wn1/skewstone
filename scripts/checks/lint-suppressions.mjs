// The suppressions file may only shrink. A fixed violation is pruned in the same change.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const file = 'eslint-suppressions.json'

execFileSync('npx', ['eslint', '.', '--prune-suppressions'], { stdio: 'inherit' })

const diff = execFileSync('git', ['diff', '--', file], { encoding: 'utf8' })
if (diff.trim()) {
  console.error(`${file} is out of date. Prune it and commit the result. A fixed violation is removed in the same change.`)
  process.exit(1)
}

const current = totals(readFileSync(file, 'utf8'))
const base = process.env.SUPPRESSION_BASE
if (!base) {
  console.log('No base ref. This suppressions file is the baseline.')
  print(current)
  process.exit(0)
}

try {
  execFileSync('git', ['rev-parse', '--verify', '--quiet', base], { stdio: 'ignore' })
} catch {
  console.error(`Base ref ${base} is not available. Fetch it before comparing suppressions.`)
  process.exit(1)
}

let previousText = ''
try {
  previousText = execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' })
} catch {
  console.log(`No ${file} on ${base}. This file is the baseline.`)
  print(current)
  process.exit(0)
}

const previous = totals(previousText)
const grown = []
for (const [rule, count] of Object.entries(current)) {
  const before = previous[rule] ?? 0
  if (count > before) grown.push(`${rule}: ${before} -> ${count}`)
}
if (grown.length) {
  console.error('Suppressions grew. Fix the code. Do not add a suppression.')
  for (const line of grown) console.error(`  ${line}`)
  process.exit(1)
}
console.log('Suppressions did not grow.')
print(current)

function totals(text) {
  const data = JSON.parse(text)
  const out = {}
  for (const rules of Object.values(data)) {
    for (const [rule, entry] of Object.entries(rules)) out[rule] = (out[rule] ?? 0) + entry.count
  }
  return out
}

function print(counts) {
  for (const [rule, count] of Object.entries(counts).sort()) console.log(`${rule}: ${count}`)
}
