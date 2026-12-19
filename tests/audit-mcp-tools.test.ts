// The MCP tools audit's generated sections come from the registries. A hand edit drifts; this fails until the script is re-run.
import { describe, expect, it } from 'vitest'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'
import { CHAT_ONLY_OPERATIONS, GUI_ONLY_OPERATIONS, OPERATIONS } from '../server/services/agent/operations'
import { blankAudit, patchAudit } from '../scripts/audit-mcp-tools'

describe('MCP tools audit', () => {
  it('matches the registries (run npx tsx scripts/audit-mcp-tools.ts)', () => {
    const doc = patchAudit(blankAudit())
    expect(patchAudit(doc), 'generated MCP tools audit is stale').toBe(doc)
  })

  it('counts the four registries', () => {
    const doc = patchAudit(blankAudit())
    expect(doc).toContain(`| OPERATIONS (MCP/REST) | ${OPERATIONS.length} |`)
    expect(doc).toContain(`| ADMIN_OPERATIONS (subset) | ${ADMIN_OPERATIONS.length} |`)
    expect(doc).toContain(`| GUI_ONLY_OPERATIONS | ${GUI_ONLY_OPERATIONS.length} |`)
    expect(doc).toContain(`| CHAT_ONLY_OPERATIONS | ${CHAT_ONLY_OPERATIONS.length} |`)
    expect(doc).toContain(`All \`${OPERATIONS.length}\` tools`)
  })

  it('lists every GUI-only op once and holds the OT transport', () => {
    const doc = patchAudit(blankAudit())
    const section = doc.match(/<!-- gui-only:begin -->([\s\S]*?)<!-- gui-only:end -->/)?.[1] ?? ''
    const names = [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!)
    expect(names.sort()).toEqual(GUI_ONLY_OPERATIONS.map((o) => o.name).sort())
    expect(section).not.toContain('reset_user_totp')
    expect(section).not.toContain('create_backup_key')
    expect(section).toContain('Justified exception to ADR 0005 parity (ADR 0033)')
    for (const shared of ['publish_page', 'publish_site_part', 'list_sites', 'create_site']) {
      expect(names, shared).not.toContain(shared)
    }
  })
})
