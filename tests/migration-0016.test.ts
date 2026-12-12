// Migration 0016: agent_changes → changes (ADR 0029). One log; content rows keep their data.
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { runMigrations } from '../server/db/migrate'

const FILE = '0016_changes_table.sql'

function insert(sqlite: Database.Database, table: string, overrides: Record<string, unknown>) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string; notnull: number; dflt_value: unknown }[]
  const row: Record<string, unknown> = {}
  for (const c of cols) {
    if (c.name in overrides) row[c.name] = overrides[c.name]
    else if (c.notnull && c.dflt_value === null) row[c.name] = /INT|BOOL/i.test(c.type) ? 0 : 'x'
  }
  const names = Object.keys(row)
  sqlite.prepare(`INSERT INTO ${table} (${names.map((n) => `"${n}"`).join(',')}) VALUES (${names.map(() => '?').join(',')})`).run(...Object.values(row))
}

describe('migration 0016 changes table', () => {
  it('renames agent_changes to changes, marks rows content, and keeps token provenance', () => {
    const all = loadMigrationsFromDir()
    expect(all.map((m) => m.name)).toContain(FILE)
    const sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = OFF')
    runMigrations(sqlite, all.filter((m) => m.name < FILE))
    insert(sqlite, 'agent_tokens', { id: 'tok_a', secret_hash: 'h1' })
    insert(sqlite, 'agent_changes', {
      id: 'chg_1',
      token_id: 'tok_a',
      owner_user_id: 'usr_a',
      title: 'Fix hours',
      reason: 'The owner asked.',
      status: 'published',
      targets: '[{"type":"page","id":"pg_1"}]',
    })

    expect(runMigrations(sqlite, all)[0]).toBe(FILE)

    const tables = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('changes','agent_changes')").all() as { name: string }[]).map((r) => r.name)
    expect(tables).toEqual(['changes'])
    const row = sqlite.prepare('SELECT id, token_id, session_id, kind, title, status, targets, snapshot FROM changes WHERE id = ?').get('chg_1') as Record<string, unknown>
    expect(row).toMatchObject({
      id: 'chg_1',
      token_id: 'tok_a',
      session_id: null,
      kind: 'content',
      title: 'Fix hours',
      status: 'published',
      targets: '[{"type":"page","id":"pg_1"}]',
      snapshot: null,
    })
    expect(runMigrations(sqlite, all)).toEqual([])
  })
})
