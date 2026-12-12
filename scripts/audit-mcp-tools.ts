#!/usr/bin/env npx tsx
// Regenerates the marked inventory section in docs/audits/2026-12-mcp-tools.md from the live registries.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { OPERATIONS, GUI_ONLY_OPERATIONS, CHAT_ONLY_OPERATIONS, inputJsonSchema } from '../server/services/agent/operations'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'
import { toolGroupOf } from '../server/services/agent/discovery'

const OUT = 'docs/audits/2026-12-mcp-tools.md'
const adminNames = new Set(ADMIN_OPERATIONS.map((o) => o.name))

function nestedCamel(schema: unknown, path = ''): string[] {
  const out: string[] = []
  if (!schema || typeof schema !== 'object') return out
  const s = schema as Record<string, unknown>
  if (s.properties && typeof s.properties === 'object') {
    for (const [k, v] of Object.entries(s.properties as Record<string, unknown>)) {
      const p = path ? `${path}.${k}` : k
      if (/[A-Z]/.test(k)) out.push(p)
      out.push(...nestedCamel(v, p))
    }
  }
  if (s.items) out.push(...nestedCamel(s.items, `${path}[]`))
  for (const key of ['anyOf', 'oneOf', 'allOf'] as const) {
    if (Array.isArray(s[key])) for (const part of s[key] as unknown[]) out.push(...nestedCamel(part, path))
  }
  return out
}

const rows = OPERATIONS.map((o) => {
  const schema = inputJsonSchema(o)
  const camel = nestedCamel(schema)
  const topCamel = camel.filter((p) => !p.includes('.'))
  const exampleOk = o.input.safeParse(o.doc.example.input).success
  const undo = o.level === 'read' ? '—' : ((o as { undo?: { kind: string } }).undo?.kind ?? 'MISSING')
  const findings: string[] = []
  if (topCamel.length) findings.push(`top-level camelCase: ${topCamel.join(', ')}`)
  else if (camel.length) findings.push(`nested camelCase (${camel.length}): e.g. ${camel.slice(0, 3).join(', ')}`)
  if (!exampleOk) findings.push('example fails zod')
  if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(o.name)) findings.push('name not verb_noun snake_case')
  return {
    name: o.name,
    group: toolGroupOf(o),
    level: o.level,
    action: String(o.action ?? '—'),
    undo,
    admin: adminNames.has(o.name) ? 'yes' : 'no',
    findings: findings.join('; ') || '—',
  }
})

const inventory = `## Tool inventory

| name | group | level | action | undo | admin op | findings |
| --- | --- | --- | --- | --- | --- | --- |
${rows.map((r) => `| \`${r.name}\` | ${r.group} | ${r.level} | \`${r.action}\` | ${r.undo} | ${r.admin} | ${r.findings} |`).join('\n')}
`

const marker = '<!-- inventory:begin -->'
const end = '<!-- inventory:end -->'

mkdirSync('docs/audits', { recursive: true })
let doc = ''
try {
  doc = readFileSync(OUT, 'utf8')
} catch {
  doc = `# MCP tools audit\n\n${marker}\n${end}\n`
}
if (!doc.includes(marker)) {
  writeFileSync(OUT, `${doc.trim()}\n\n${marker}\n${inventory}\n${end}\n`)
} else {
  writeFileSync(OUT, doc.replace(new RegExp(`${marker}[\\s\\S]*?${end}`), `${marker}\n${inventory}\n${end}`))
}
console.log(`Updated inventory in ${OUT} (${rows.length} tools, ${rows.filter((r) => r.findings !== '—').length} with casing notes)`)
console.log(`GUI_ONLY=${GUI_ONLY_OPERATIONS.length} CHAT_ONLY=${CHAT_ONLY_OPERATIONS.length} ADMIN=${ADMIN_OPERATIONS.length}`)
