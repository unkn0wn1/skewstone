#!/usr/bin/env npx tsx
// Regenerates the MCP tools audit sections from the live registries.
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { OPERATIONS, GUI_ONLY_OPERATIONS, CHAT_ONLY_OPERATIONS, inputJsonSchema } from '../server/services/agent/operations'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'
import { toolGroupOf } from '../server/services/agent/discovery'

const GUI_BEGIN = '<!-- gui-only:begin -->'
const GUI_END = '<!-- gui-only:end -->'
const COUNTS_BEGIN = '<!-- counts:begin -->'
const COUNTS_END = '<!-- counts:end -->'
const INVENTORY_BEGIN = '<!-- inventory:begin -->'
const INVENTORY_END = '<!-- inventory:end -->'

/** Empty audit with the markers the generator fills from the registries. */
export function blankAudit(): string {
  return [
    `# MCP tools audit`,
    '',
    `**Scope:** All \`0\` tools in \`OPERATIONS\` (MCP / agent REST), plus GUI-only and chat-only registries for ADR 0005 parity.`,
    `**Regenerate:** \`npx tsx scripts/audit-mcp-tools.ts\` (replaces the marked GUI-only table, counts and inventory).`,
    '',
    GUI_BEGIN,
    GUI_END,
    '',
    COUNTS_BEGIN,
    COUNTS_END,
    '',
    INVENTORY_BEGIN,
    INVENTORY_END,
    '',
  ].join('\n')
}

/**
 * GUI-only on purpose. The audit names them so a later pass does not treat them as parity gaps.
 * One sentence each, kept here (not on the op) because the hold is an owner decision, not runtime behaviour.
 */
const HELD_GROUPS: { names: string[]; reason: string }[] = [
  {
    names: ['apply_page_ops', 'undo_page_op', 'list_page_ops'],
    reason: 'Justified exception to ADR 0005 parity (ADR 0033): the editor\'s live page OT, whose drafts the block-edit ops also write.',
  },
  {
    names: ['finish_install_mail_connect'],
    reason: 'Google OAuth browser callback. Start is on MCP; the signed state finishes the grant in install.db.',
  },
  {
    names: ['list_oidc_login_providers', 'start_oidc_sign_in', 'finish_oidc_sign_in'],
    reason: 'Company OpenID Connect browser sign-in. A token cannot complete a person\'s login.',
  },
]

function heldReason(name: string): string | undefined {
  return HELD_GROUPS.find((g) => g.names.includes(name))?.reason
}

function cell(text: string): string {
  return text.replace(/\|/g, '/')
}

export function guiOnlySection(): string {
  const held = new Map<string, string>()
  for (const group of HELD_GROUPS) {
    for (const name of group.names) {
      if (held.has(name)) throw new Error(`Held op listed twice: ${name}`)
      held.set(name, group.reason)
    }
  }
  const names = new Set(GUI_ONLY_OPERATIONS.map((o) => o.name))
  for (const name of held.keys()) {
    if (!names.has(name)) throw new Error(`Held op ${name} is not in GUI_ONLY_OPERATIONS`)
  }
  const groups = HELD_GROUPS.map((g) => `- ${g.names.map((n) => `\`${n}\``).join(', ')}: ${g.reason}`).join('\n')
  const rows = GUI_ONLY_OPERATIONS.map((o) => {
    const undo = o.level === 'read' ? '—' : (o.undo?.kind ?? 'MISSING')
    const note = held.get(o.name) ?? 'Parity gap.'
    const action = o.action ?? '—'
    return `| \`${o.name}\` | ${o.level} | \`${action}\` | ${undo} | ${cell(o.doc.summary)} | ${note} |`
  })
  return `## GUI-only operations

Generated from \`GUI_ONLY_OPERATIONS\`. A name here is not on MCP. Ops that moved to \`OPERATIONS\` are in the inventory below, not in this table.

Held back, not parity gaps:

${groups}

| name | level | action | undo | summary | note |
| --- | --- | --- | --- | --- | --- |
${rows.join('\n')}
`
}

export function countsSection(): string {
  return `## Counts

| Registry | Count |
| --- | ---: |
| OPERATIONS (MCP/REST) | ${OPERATIONS.length} |
| ADMIN_OPERATIONS (subset) | ${ADMIN_OPERATIONS.length} |
| GUI_ONLY_OPERATIONS | ${GUI_ONLY_OPERATIONS.length} |
| CHAT_ONLY_OPERATIONS | ${CHAT_ONLY_OPERATIONS.length} |
`
}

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

export function inventorySection(): string {
  const adminNames = new Set(ADMIN_OPERATIONS.map((o) => o.name))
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
  return `## Tool inventory

| name | group | level | action | undo | admin op | findings |
| --- | --- | --- | --- | --- | --- | --- |
${rows.map((r) => `| \`${r.name}\` | ${r.group} | ${r.level} | \`${r.action}\` | ${r.undo} | ${r.admin} | ${r.findings} |`).join('\n')}
`
}

function replaceMarked(doc: string, begin: string, end: string, body: string): string {
  const block = `${begin}\n${body}\n${end}`
  if (doc.includes(begin) && doc.includes(end)) {
    return doc.replace(new RegExp(`${begin}[\\s\\S]*?${end}`), () => block)
  }
  return doc
}

/** Rewrite the generated sections. Throws if a marked region is missing after the one-time heading swap. */
export function patchAudit(doc: string): string {
  let next = doc
  if (!next.includes(GUI_BEGIN)) {
    if (!/## GUI-only operations \(parity gaps\)/.test(next)) throw new Error('GUI-only heading missing')
    next = next.replace(/## GUI-only operations \(parity gaps\)[\s\S]*?(?=## Chat-only)/, () => `${GUI_BEGIN}\n${guiOnlySection()}\n${GUI_END}\n\n`)
  } else {
    next = replaceMarked(next, GUI_BEGIN, GUI_END, guiOnlySection())
  }
  if (!next.includes(COUNTS_BEGIN)) {
    if (!/## Counts\n/.test(next)) throw new Error('Counts heading missing')
    next = next.replace(/## Counts\n[\s\S]*?(?=## Proposed follow-up PRs)/, () => `${COUNTS_BEGIN}\n${countsSection()}\n${COUNTS_END}\n\n`)
  } else {
    next = replaceMarked(next, COUNTS_BEGIN, COUNTS_END, countsSection())
  }
  if (!next.includes(INVENTORY_BEGIN)) throw new Error('inventory markers missing')
  next = replaceMarked(next, INVENTORY_BEGIN, INVENTORY_END, inventorySection())
  next = next.replace(/All `\d+` tools/, `All \`${OPERATIONS.length}\` tools`)
  next = next.replace(
    /\*\*Regenerate inventory:\*\* `npx tsx scripts\/audit-mcp-tools\.ts` \(replaces the marked inventory section\)\./,
    '**Regenerate:** `npx tsx scripts/audit-mcp-tools.ts` (replaces the marked GUI-only table, counts and inventory).',
  )
  return next
}

function isDirectRun(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  return import.meta.url === pathToFileURL(resolve(entry)).href
}

export function writeAudit(doc = blankAudit()): { tools: number; flagged: number; doc: string } {
  const next = patchAudit(doc)
  const flagged = (inventorySection().match(/top-level camelCase|nested camelCase|example fails|not verb_noun/g) ?? []).length
  return { tools: OPERATIONS.length, flagged, doc: next }
}

if (isDirectRun()) {
  const result = writeAudit()
  process.stdout.write(result.doc)
  console.error(`Generated MCP tools audit (${result.tools} tools, ${result.flagged} inventory rows with casing notes)`)
  console.error(`GUI_ONLY=${GUI_ONLY_OPERATIONS.length} CHAT_ONLY=${CHAT_ONLY_OPERATIONS.length} ADMIN=${ADMIN_OPERATIONS.length}`)
}
