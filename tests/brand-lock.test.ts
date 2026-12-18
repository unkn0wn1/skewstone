// Publishers may change words on a menu, banner and footer. The look, and a section's CSS, stay with a designer.
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { INSTALL_MIGRATIONS } from '../server/db/install-migrations'
import { runMigrations } from '../server/db/migrate'
import { AppError } from '../server/services/errors'
import { applyPageOps, createPage } from '../server/services/pages'
import { createSitePart, editSitePart, getSitePart } from '../server/services/site-parts'
import { IMG, setup } from './helpers'

function code(fn: () => unknown): string {
  try {
    fn()
    return 'ok'
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
}

function message(fn: () => unknown): string {
  try {
    fn()
    return ''
  } catch (error) {
    if (error instanceof AppError) return error.message
    throw error
  }
}

describe('brand lock: words and look', () => {
  it('a publisher can change menu items, banner text and footer words, and cannot change the header, a tile, banner colour, footer layout or section CSS', () => {
    const s = setup()
    const menuId = createSitePart(s.ctx, 'menu', 'main', 'Menu')
    const menu = getSitePart(s.ctx, menuId)
    const words = { schemaVersion: 1, items: [{ id: 'b_home0001', label: 'Home', target: { type: 'url', url: '/' }, children: [] }] }
    expect(code(() => editSitePart(s.ctx, s.publisher, menuId, menu.revision, words))).toBe('ok')
    const tiled = { schemaVersion: 1, items: [{ id: 'b_home0001', label: 'Home', target: { type: 'url', url: '/' }, children: [{ id: 'b_tile0001', label: 'Tile', target: { type: 'url', url: '/a' }, featured: true }] }] }
    expect(code(() => editSitePart(s.ctx, s.publisher, menuId, getSitePart(s.ctx, menuId).revision, tiled))).toBe('forbidden')
    expect(message(() => editSitePart(s.ctx, s.publisher, menuId, getSitePart(s.ctx, menuId).revision, tiled))).toBe("You can't change the header, footer and menus.")
    expect(code(() => editSitePart(s.ctx, s.editor, menuId, getSitePart(s.ctx, menuId).revision, tiled))).toBe('ok')

    const bannerId = createSitePart(s.ctx, 'banner', 'top', 'Banner')
    const banner = getSitePart(s.ctx, bannerId)
    expect(code(() => editSitePart(s.ctx, s.publisher, bannerId, banner.revision, { ...(banner.doc as object), message: 'Open today', enabled: true }))).toBe('ok')
    const tone = getSitePart(s.ctx, bannerId)
    expect(code(() => editSitePart(s.ctx, s.publisher, bannerId, tone.revision, { ...(tone.doc as object), tone: 'urgent' }))).toBe('forbidden')
    expect(code(() => editSitePart(s.ctx, s.editor, bannerId, tone.revision, { ...(tone.doc as object), tone: 'urgent' }))).toBe('ok')

    const footerId = createSitePart(s.ctx, 'footer', 'site', 'Footer')
    const footer = getSitePart(s.ctx, footerId)
    expect(code(() => editSitePart(s.ctx, s.publisher, footerId, footer.revision, { ...(footer.doc as object), charityNumber: '1234567' }))).toBe('ok')
    const layout = getSitePart(s.ctx, footerId)
    expect(code(() => editSitePart(s.ctx, s.publisher, footerId, layout.revision, { ...(layout.doc as object), layout: 'columns' }))).toBe('forbidden')

    const headerId = createSitePart(s.ctx, 'header', 'site', 'Header')
    const header = getSitePart(s.ctx, headerId)
    expect(code(() => editSitePart(s.ctx, s.publisher, headerId, header.revision, { ...(header.doc as object), style: 'centred' }))).toBe('forbidden')
    expect(code(() => editSitePart(s.ctx, s.editor, headerId, header.revision, { ...(header.doc as object), style: 'centred' }))).toBe('ok')

    const { page } = createPage(s.ctx, s.publisher, { title: 'Appeal', template: 'standard' })
    applyPageOps(s.ctx, s.publisher, page.id, 0, [{ op: 'add_block', block: { id: 'b_css01', type: 'Hero', props: { heading: 'Hello', image: IMG } } }])
    const css = [{ op: 'set_block_css' as const, blockId: 'b_css01', css: '.wrap { color: red }' }]
    expect(code(() => applyPageOps(s.ctx, s.publisher, page.id, 1, css))).toBe('forbidden')
    expect(message(() => applyPageOps(s.ctx, s.publisher, page.id, 1, css))).toBe("You can't change a section's CSS.")
    expect(code(() => applyPageOps(s.ctx, s.editor, page.id, 1, css))).toBe('ok')
  })
})

describe('install migration 0006', () => {
  it('turns an editor membership into designer, and running the statements again is safe', () => {
    const step = INSTALL_MIGRATIONS.find((m) => m.name === '0006_role_designer.sql')!
    const prior = INSTALL_MIGRATIONS.filter((m) => m.name < '0006_role_designer.sql')
    const db = new Database(':memory:')
    runMigrations(db, prior)
    db.prepare(`INSERT INTO identities (id, email, name, status, platform_operator, created_at) VALUES ('idn_ed', 'ed@example.org', 'Ed', 'active', 0, '2026-01-01T00:00:00.000Z')`).run()
    db.prepare(`INSERT INTO sites (id, slug, name, status, storage_ref, created_at) VALUES ('site_one', 'one', 'One', 'active', 'v2', '2026-01-01T00:00:00.000Z')`).run()
    db.prepare(`INSERT INTO memberships (identity_id, site_id, role, status, invited_by, created_at) VALUES ('idn_ed', 'site_one', 'editor', 'active', NULL, '2026-01-01T00:00:00.000Z')`).run()
    expect(runMigrations(db, INSTALL_MIGRATIONS)).toContain('0006_role_designer.sql')
    expect(db.prepare('SELECT role FROM memberships WHERE identity_id = ?').get('idn_ed')).toEqual({ role: 'designer' })
    db.prepare(`INSERT INTO identities (id, email, name, status, platform_operator, created_at) VALUES ('idn_new', 'new@example.org', 'New', 'active', 0, '2026-01-01T00:00:00.000Z')`).run()
    expect(() => db.prepare(`INSERT INTO memberships (identity_id, site_id, role, status, invited_by, created_at) VALUES ('idn_new', 'site_one', 'editor', 'active', NULL, '2026-01-01T00:00:00.000Z')`).run()).toThrow()
    for (const statement of step.sql.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)) db.exec(statement)
    expect(db.prepare('SELECT role FROM memberships WHERE identity_id = ?').get('idn_ed')).toEqual({ role: 'designer' })
    expect(runMigrations(db, INSTALL_MIGRATIONS)).toEqual([])
    db.close()
  })
})
