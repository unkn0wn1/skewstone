// A site that already chose showcase, and never set a shape, keeps that look after the sheet stops setting it.
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { runMigrations } from '../server/db/migrate'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { SHOWCASE_SHAPE } from '../shared/showcase-look'

const FILE = '0018_showcase_shape.sql'

function site(sqlite: Database.Database, id: string) {
  sqlite.prepare('INSERT INTO sites (id, name, created_at) VALUES (?, ?, ?)').run(id, id, '2026-12-14T00:00:00.000Z')
}

function brand(sqlite: Database.Database, siteId: string, versionId: string, doc: Record<string, unknown>, published = false) {
  sqlite.prepare(
    `INSERT INTO versions (id, site_id, target_type, target_id, number, doc, schema_version, kind, actor_key, author_id, sealed, created_at, updated_at)
     VALUES (?, ?, 'brand', ?, 1, ?, 1, 'created', 'user:test', 'user_test', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z')`,
  ).run(versionId, siteId, `brand_${siteId}`, JSON.stringify(doc))
  sqlite.prepare(
    `INSERT INTO brand_packs (id, site_id, draft_version_id, published_version_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z')`,
  ).run(`pack_${siteId}`, siteId, versionId, published ? versionId : null)
}

function docOf(sqlite: Database.Database, versionId: string): Record<string, unknown> {
  const row = sqlite.prepare('SELECT doc FROM versions WHERE id = ?').get(versionId) as { doc: string }
  return JSON.parse(row.doc) as Record<string, unknown>
}

describe('migration 0018 showcase shape', () => {
  it('writes the showcase shape only where the theme is showcase and no shape field is set, then does nothing again', () => {
    const all = loadMigrationsFromDir()
    const sqlite = new Database(':memory:')
    runMigrations(sqlite, all.filter((m) => m.name < FILE))

    site(sqlite, 'site_showcase')
    site(sqlite, 'site_custom')
    site(sqlite, 'site_default')
    brand(sqlite, 'site_showcase', 'ver_showcase_draft', { schemaVersion: 1, theme: 'showcase' })
    sqlite.prepare(
      `INSERT INTO versions (id, site_id, target_type, target_id, number, doc, schema_version, kind, actor_key, author_id, sealed, created_at, updated_at)
       VALUES ('ver_showcase_live', 'site_showcase', 'brand', 'brand_site_showcase', 2, ?, 1, 'published', 'user:test', 'user_test', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z')`,
    ).run(JSON.stringify({ schemaVersion: 1, theme: 'showcase' }))
    sqlite.prepare(`UPDATE brand_packs SET published_version_id = 'ver_showcase_live' WHERE id = 'pack_site_showcase'`).run()
    sqlite.prepare(
      `INSERT INTO versions (id, site_id, target_type, target_id, number, doc, schema_version, kind, actor_key, author_id, sealed, created_at, updated_at)
       VALUES ('ver_showcase_old', 'site_showcase', 'brand', 'brand_site_showcase', 3, ?, 1, 'created', 'user:test', 'user_test', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z')`,
    ).run(JSON.stringify({ schemaVersion: 1, theme: 'showcase' }))
    brand(sqlite, 'site_custom', 'ver_custom', { schemaVersion: 1, theme: 'showcase', shape: { corners: 'none' } }, true)
    brand(sqlite, 'site_default', 'ver_default', { schemaVersion: 1, theme: 'default' }, true)
    const pageDoc = JSON.stringify({ schemaVersion: 1, theme: 'showcase', blocks: [{ type: 'Hero', props: { heading: 'Stay' } }] })
    sqlite.prepare(
      `INSERT INTO versions (id, site_id, target_type, target_id, number, doc, schema_version, kind, actor_key, author_id, sealed, created_at, updated_at)
       VALUES ('ver_page', 'site_showcase', 'page', 'pg_home', 1, ?, 1, 'published', 'user:test', 'user_test', 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z')`,
    ).run(pageDoc)

    expect(runMigrations(sqlite, all.filter((m) => m.name <= FILE))).toEqual([FILE])

    expect(docOf(sqlite, 'ver_showcase_draft').shape).toEqual(SHOWCASE_SHAPE)
    expect(docOf(sqlite, 'ver_showcase_live').shape).toEqual(SHOWCASE_SHAPE)
    expect(docOf(sqlite, 'ver_showcase_old').shape).toBeUndefined()
    expect(docOf(sqlite, 'ver_custom').shape).toEqual({ corners: 'none' })
    expect(docOf(sqlite, 'ver_default').shape).toBeUndefined()
    expect(docOf(sqlite, 'ver_default').theme).toBe('default')
    expect((sqlite.prepare('SELECT doc FROM versions WHERE id = ?').get('ver_page') as { doc: string }).doc).toBe(pageDoc)

    const before = sqlite.prepare('SELECT id, doc FROM versions ORDER BY id').all()
    expect(runMigrations(sqlite, all.filter((m) => m.name <= FILE))).toEqual([])
    expect(sqlite.prepare('SELECT id, doc FROM versions ORDER BY id').all()).toEqual(before)

    const other = new Database(':memory:')
    runMigrations(other, all.filter((m) => m.name < FILE))
    site(other, 'site_other')
    brand(other, 'site_other', 'ver_other', { schemaVersion: 1, theme: 'showcase' }, true)
    runMigrations(other, all.filter((m) => m.name <= FILE))
    expect(docOf(other, 'ver_other').shape).toEqual(SHOWCASE_SHAPE)
  })
})
