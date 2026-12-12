// ADR 0029: settings and brand snapshot writes are undoable via undo_change / admin undo.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { brandPacks, changes, sites } from '../server/db/schema'
import { getBrand } from '../server/services/brand'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { readSettings } from '../shared/settings'
import { callOperation, drain, world } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

describe('settings and brand snapshot undo', () => {
  it('MCP: update_settings then undo_change restores the prior name', async () => {
    const w = await world()
    const before = w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.name
    callOperation(w.ctx, w.agent, 'update_settings', { patch: { name: 'Undone Charity' }, reason: REASON })
    expect(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.name).toBe('Undone Charity')
    const row = w.ctx.db.select().from(changes).where(eq(changes.kind, 'snapshot')).orderBy(changes.createdAt).all().at(-1)!
    expect(row.status).toBe('published')
    expect(row.tokenId).toBe(w.tokenId)
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the name back.' })
    expect(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.name).toBe(before)
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: update_settings then admin_undo_agent_change restores titlePattern', async () => {
    const w = await world()
    const before = readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).titlePattern
    invoke(w.ctx, guiPrincipal(w.admin), 'update_settings', { titlePattern: '%page% · UndoTest' })
    expect(readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).titlePattern).toBe('%page% · UndoTest')
    const row = w.ctx.db.select().from(changes).where(eq(changes.kind, 'snapshot')).all().at(-1)!
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Restore the title pattern.' })
    expect(readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).titlePattern).toBe(before)
  })

  it('MCP: publish_brand then undo_change restores the prior published brand', async () => {
    const w = await world()
    // Seed a known published brand so undo restores a prior live version (not first-publish → null).
    callOperation(w.ctx, w.agent, 'edit_brand', { set: { customCss: '.undo-brand-base { color: blue; }' }, reason: REASON })
    callOperation(w.ctx, w.agent, 'publish_brand', { reason: REASON })
    await drain(w)
    const beforePub = getBrand(w.ctx).pack.publishedVersionId
    expect(beforePub).toBeTruthy()

    callOperation(w.ctx, w.agent, 'edit_brand', { set: { customCss: '.undo-brand-test { color: red; }' }, reason: REASON })
    callOperation(w.ctx, w.agent, 'publish_brand', { reason: REASON })
    await drain(w)
    const afterPub = getBrand(w.ctx).pack.publishedVersionId
    expect(afterPub).toBeTruthy()
    expect(afterPub).not.toBe(beforePub)
    expect(getBrand(w.ctx).doc.customCss).toContain('undo-brand-test')

    const row = w.ctx.db
      .select()
      .from(changes)
      .where(eq(changes.kind, 'snapshot'))
      .all()
      .filter((r) => (r.snapshot as { op?: string } | null)?.op === 'publish_brand')
      .at(-1)!
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Restore the brand.' })
    await drain(w)
    const restored = getBrand(w.ctx)
    // Undo republishes the prior doc as a new version (same as content undo), so the id moves.
    expect(restored.pack.publishedVersionId).toBeTruthy()
    expect(restored.pack.publishedVersionId).not.toBe(afterPub)
    expect(restored.doc.customCss).toContain('undo-brand-base')
    expect(restored.doc.customCss ?? '').not.toContain('undo-brand-test')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: edit+publish brand then admin undo restores published pointer', async () => {
    const w = await world()
    const brand0 = getBrand(w.ctx)
    invoke(w.ctx, guiPrincipal(w.admin), 'edit_brand', {
      baseRevision: brand0.revision,
      ops: [{ op: 'replace', doc: { ...brand0.doc, customCss: '.gui-undo-base { opacity: 0.9; }' } }],
    })
    invoke(w.ctx, guiPrincipal(w.admin), 'publish_brand', {})
    await drain(w)
    const beforePub = getBrand(w.ctx).pack.publishedVersionId
    expect(beforePub).toBeTruthy()

    const brand = getBrand(w.ctx)
    invoke(w.ctx, guiPrincipal(w.admin), 'edit_brand', {
      baseRevision: brand.revision,
      ops: [{ op: 'replace', doc: { ...brand.doc, customCss: '.gui-undo-brand { margin: 1rem; }' } }],
    })
    invoke(w.ctx, guiPrincipal(w.admin), 'publish_brand', {})
    await drain(w)
    expect(getBrand(w.ctx).doc.customCss).toContain('gui-undo-brand')
    const row = w.ctx.db
      .select()
      .from(changes)
      .where(eq(changes.kind, 'snapshot'))
      .all()
      .filter((r) => (r.snapshot as { op?: string } | null)?.op === 'publish_brand')
      .at(-1)!
    const afterPub = getBrand(w.ctx).pack.publishedVersionId
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Undo the brand publish.' })
    await drain(w)
    const restored = getBrand(w.ctx)
    expect(restored.pack.publishedVersionId).toBeTruthy()
    expect(restored.pack.publishedVersionId).not.toBe(afterPub)
    expect(restored.doc.customCss).toContain('gui-undo-base')
    expect(restored.doc.customCss ?? '').not.toContain('gui-undo-brand')
  })
})
