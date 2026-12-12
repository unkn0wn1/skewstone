// ADR 0029: page types, redirects and embeds snapshot writes are undoable.
import { and, eq, isNull } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, embeds, redirects } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { getTemplate, listTemplates } from '../server/services/templates'
import { callOperation, drain, world } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

function lastSnapshot(ctx: Parameters<typeof callOperation>[0], op: string) {
  return ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === op)
    .at(-1)!
}

describe('page types, redirects and embeds snapshot undo', () => {
  it('MCP: publish_page_type then undo_change restores prior published rules', async () => {
    const w = await world()
    const key = 'undo-ptype'
    callOperation(w.ctx, w.agent, 'define_page_type', {
      key,
      rules: { label: 'Undo base', allowed_blocks: ['RichText', 'Hero'], required_blocks: [], starting_blocks: [] },
      reason: REASON,
    })
    callOperation(w.ctx, w.agent, 'publish_page_type', { key, reason: REASON })
    await drain(w)
    const beforePub = listTemplates(w.ctx).find((t) => t.key === key)!.publishedVersionId
    expect(beforePub).toBeTruthy()

    callOperation(w.ctx, w.agent, 'update_page_type', { key, set: { label: 'Undo next' }, reason: REASON })
    callOperation(w.ctx, w.agent, 'publish_page_type', { key, reason: REASON })
    await drain(w)
    const afterPub = listTemplates(w.ctx).find((t) => t.key === key)!.publishedVersionId
    expect(afterPub).not.toBe(beforePub)
    expect(getTemplate(w.ctx, listTemplates(w.ctx).find((t) => t.key === key)!.id).doc.label).toBe('Undo next')

    const row = lastSnapshot(w.ctx, 'publish_page_type')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Restore the page type.' })
    await drain(w)
    const restored = listTemplates(w.ctx).find((t) => t.key === key)!
    expect(restored.publishedVersionId).toBeTruthy()
    expect(restored.publishedVersionId).not.toBe(afterPub)
    expect(getTemplate(w.ctx, restored.id).doc.label).toBe('Undo base')
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('GUI: create_redirect then admin undo removes it', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'create_redirect', { fromPath: '/undo-old', toPath: '/events', statusCode: 301 })
    const created = w.ctx.db.select().from(redirects).where(and(eq(redirects.siteId, w.ctx.siteId), eq(redirects.fromPath, '/undo-old'))).get()
    expect(created).toBeTruthy()
    const row = lastSnapshot(w.ctx, 'create_redirect')
    expect(row.tokenId).toBeNull()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Remove the redirect.' })
    expect(w.ctx.db.select().from(redirects).where(eq(redirects.id, created!.id)).get()).toBeUndefined()
  })

  it('MCP: delete_redirect then undo_change restores the row', async () => {
    const w = await world()
    const made = callOperation(w.ctx, w.agent, 'create_redirect', {
      from_path: '/undo-del',
      to_path: '/events',
      status_code: 301,
      reason: REASON,
    }) as { id: string }
    callOperation(w.ctx, w.agent, 'delete_redirect', { redirect_id: made.id, reason: REASON })
    expect(w.ctx.db.select().from(redirects).where(eq(redirects.id, made.id)).get()).toBeUndefined()
    const row = lastSnapshot(w.ctx, 'delete_redirect')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the redirect back.' })
    const restored = w.ctx.db.select().from(redirects).where(eq(redirects.id, made.id)).get()
    expect(restored?.fromPath).toBe('/undo-del')
    expect(restored?.toPath).toBe('/events')
  })

  it('MCP: create_embed then undo_change archives it', async () => {
    const w = await world()
    const made = callOperation(w.ctx, w.agent, 'create_embed', {
      provider: 'tally',
      name: 'Undo form',
      config: { formId: 'undoform1' },
      reason: REASON,
    }) as { id: string }
    expect(w.ctx.db.select().from(embeds).where(and(eq(embeds.id, made.id), isNull(embeds.archivedAt))).get()).toBeTruthy()
    const row = lastSnapshot(w.ctx, 'create_embed')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Archive the embed.' })
    expect(w.ctx.db.select().from(embeds).where(eq(embeds.id, made.id)).get()!.archivedAt).toBeTruthy()
  })

  it('GUI: archive_embed then admin undo unarchives it', async () => {
    const w = await world()
    const made = invoke(w.ctx, guiPrincipal(w.admin), 'create_embed', {
      provider: 'tally',
      name: 'Archive me',
      config: { formId: 'archiveundo1' },
    }) as { id: string }
    invoke(w.ctx, guiPrincipal(w.admin), 'archive_embed', { embed_id: made.id })
    expect(w.ctx.db.select().from(embeds).where(eq(embeds.id, made.id)).get()!.archivedAt).toBeTruthy()
    const row = lastSnapshot(w.ctx, 'archive_embed')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Bring the embed back.' })
    expect(w.ctx.db.select().from(embeds).where(and(eq(embeds.id, made.id), isNull(embeds.archivedAt))).get()).toBeTruthy()
  })
})
