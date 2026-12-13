// The MCP tools audit's generated sections come from the registries. A hand edit drifts; this fails until the script is re-run.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'
import { CHAT_ONLY_OPERATIONS, GUI_ONLY_OPERATIONS, OPERATIONS } from '../server/services/agent/operations'
import { AUDIT_PATH, patchAudit } from '../scripts/audit-mcp-tools'

describe('MCP tools audit', () => {
  it('matches the registries (run npx tsx scripts/audit-mcp-tools.ts)', () => {
    const doc = readFileSync(AUDIT_PATH, 'utf8')
    expect(patchAudit(doc), `${AUDIT_PATH} is stale`).toBe(doc)
  })

  it('counts the four registries', () => {
    const doc = readFileSync(AUDIT_PATH, 'utf8')
    expect(doc).toContain(`| OPERATIONS (MCP/REST) | ${OPERATIONS.length} |`)
    expect(doc).toContain(`| ADMIN_OPERATIONS (subset) | ${ADMIN_OPERATIONS.length} |`)
    expect(doc).toContain(`| GUI_ONLY_OPERATIONS | ${GUI_ONLY_OPERATIONS.length} |`)
    expect(doc).toContain(`| CHAT_ONLY_OPERATIONS | ${CHAT_ONLY_OPERATIONS.length} |`)
    expect(doc).toContain(`All \`${OPERATIONS.length}\` tools`)
  })

  it('lists every GUI-only op once and holds the OT transport', () => {
    const doc = readFileSync(AUDIT_PATH, 'utf8')
    const section = doc.match(/<!-- gui-only:begin -->([\s\S]*?)<!-- gui-only:end -->/)?.[1] ?? ''
    const names = [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!)
    expect(names.sort()).toEqual(GUI_ONLY_OPERATIONS.map((o) => o.name).sort())
    expect(section).not.toContain('reset_user_totp')
    expect(section).not.toContain('create_backup_key')
    expect(section).toContain("The builder's live OT transport. MCP has its own page edit tools.")
    for (const shared of ['publish_page', 'publish_site_part', 'list_sites', 'create_site']) {
      expect(names, shared).not.toContain(shared)
    }
  })
})
