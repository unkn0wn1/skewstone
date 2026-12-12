// ADR 0029: preview-link writes are undoable via admin undo.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, previewLinks } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { applyPageOps, createPage } from '../server/services/pages'
import { updateSettings } from '../server/services/settings'
import { world } from './agent-helpers'

const ORIGIN = 'https://preview.example.org'

afterEach(() => {
  delete process.env.SITEBUILDER_PREVIEW_ORIGIN
  delete process.env.SITEBUILDER_PREVIEW_LINKS
  delete process.env.SITEBUILDER_SECRET_KEY
})

function lastSnapshot(ctx: Parameters<typeof invoke>[0], op: string) {
  return ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === op)
    .at(-1)!
}

async function ready() {
  process.env.SITEBUILDER_PREVIEW_ORIGIN = ORIGIN
  delete process.env.SITEBUILDER_PREVIEW_LINKS
  const w = await world()
  updateSettings(w.ctx, w.admin, { previewLinks: { enabled: true } })
  const { page } = createPage(w.ctx, w.publisher, { title: 'Preview undo', template: 'standard' })
  applyPageOps(w.ctx, w.publisher, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Embargoed' } } }])
  return { w, pageId: page.id }
}

describe('preview link snapshot undo', () => {
  it('GUI: create_preview_link then admin undo revokes it', async () => {
    const { w, pageId } = await ready()
    const created = invoke(w.ctx, guiPrincipal(w.admin), 'create_preview_link', {
      subjectType: 'page',
      subjectId: pageId,
      label: 'Trustees',
    }) as { link: { id: string; state: string } }
    expect(created.link.state).toBe('active')
    const row = lastSnapshot(w.ctx, 'create_preview_link')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'End that share link.' })
    expect(w.ctx.db.select().from(previewLinks).where(eq(previewLinks.id, created.link.id)).get()!.revokedAt).toBeTruthy()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: revoke_preview_link then admin undo clears revokedAt', async () => {
    const { w, pageId } = await ready()
    const created = invoke(w.ctx, guiPrincipal(w.admin), 'create_preview_link', {
      subjectType: 'page',
      subjectId: pageId,
    }) as { link: { id: string } }
    invoke(w.ctx, guiPrincipal(w.admin), 'revoke_preview_link', { link_id: created.link.id })
    expect(w.ctx.db.select().from(previewLinks).where(eq(previewLinks.id, created.link.id)).get()!.revokedAt).toBeTruthy()
    const row = lastSnapshot(w.ctx, 'revoke_preview_link')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Restore the share link.' })
    expect(w.ctx.db.select().from(previewLinks).where(eq(previewLinks.id, created.link.id)).get()!.revokedAt).toBeNull()
  })

  it('GUI: revoke_all_preview_links then admin undo restores prior active links', async () => {
    const { w, pageId } = await ready()
    const a = invoke(w.ctx, guiPrincipal(w.admin), 'create_preview_link', { subjectType: 'page', subjectId: pageId }) as { link: { id: string } }
    const b = invoke(w.ctx, guiPrincipal(w.admin), 'create_preview_link', { subjectType: 'page', subjectId: pageId }) as { link: { id: string } }
    invoke(w.ctx, guiPrincipal(w.admin), 'revoke_all_preview_links', {})
    expect(w.ctx.db.select().from(previewLinks).where(eq(previewLinks.id, a.link.id)).get()!.revokedAt).toBeTruthy()
    expect(w.ctx.db.select().from(previewLinks).where(eq(previewLinks.id, b.link.id)).get()!.revokedAt).toBeTruthy()
    const row = lastSnapshot(w.ctx, 'revoke_all_preview_links')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Restore all share links.' })
    expect(w.ctx.db.select().from(previewLinks).where(eq(previewLinks.id, a.link.id)).get()!.revokedAt).toBeNull()
    expect(w.ctx.db.select().from(previewLinks).where(eq(previewLinks.id, b.link.id)).get()!.revokedAt).toBeNull()
  })
})
