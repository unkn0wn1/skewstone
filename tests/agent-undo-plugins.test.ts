// ADR 0029: plugin manage writes are undoable via undo_change / admin undo.
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, plugins, pluginSettings } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { callOperation, drain, world } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

function noteFiles(id: string, withSettings = false) {
  const manifest: Record<string, unknown> = {
    id,
    name: id,
    version: '1.0.0',
    sitebuilder: '>=0.1.0 <0.3.0',
    permissions: withSettings ? ['blocks', 'settings'] : ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    blocks: [
      {
        type: 'Note',
        v: 1,
        label: 'Note',
        category: 'Text',
        props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
        template: 'note.html',
        example: { heading: 'Hello' },
      },
    ],
  }
  if (withSettings) {
    manifest.settings = {
      type: 'object',
      fields: { greeting: { type: 'string', max: 40, default: 'Hi' } },
    }
  }
  return { 'plugin.json': JSON.stringify(manifest), 'note.html': '<section>Hello</section>' }
}

function lastSnapshot(ctx: Parameters<typeof callOperation>[0], op: string) {
  return ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === op)
    .at(-1)!
}

describe('plugin snapshot undo', () => {
  it('MCP: install_plugin then undo_change uninstalls it', async () => {
    const w = await world()
    const installed = (await callOperation(w.ctx, w.agent, 'install_plugin', {
      files: noteFiles('undo-install'),
      reason: REASON,
    })) as { status: string; pluginId: string }
    expect(installed.status).toBe('enabled')
    expect(w.ctx.db.select().from(plugins).where(and(eq(plugins.siteId, w.ctx.siteId), eq(plugins.pluginId, 'undo-install'))).get()).toBeTruthy()
    const row = lastSnapshot(w.ctx, 'install_plugin')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Take the plugin out.' })
    expect(w.ctx.db.select().from(plugins).where(and(eq(plugins.siteId, w.ctx.siteId), eq(plugins.pluginId, 'undo-install'))).get()).toBeUndefined()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })

  it('MCP: set_plugin_enabled then undo_change restores prior status', async () => {
    const w = await world()
    await callOperation(w.ctx, w.agent, 'install_plugin', { files: noteFiles('undo-enable'), reason: REASON })
    await callOperation(w.ctx, w.agent, 'set_plugin_enabled', { plugin_id: 'undo-enable', enabled: false, reason: REASON })
    expect(w.ctx.db.select().from(plugins).where(eq(plugins.pluginId, 'undo-enable')).get()!.status).toBe('disabled')
    const row = lastSnapshot(w.ctx, 'set_plugin_enabled')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Turn it back on.' })
    expect(w.ctx.db.select().from(plugins).where(eq(plugins.pluginId, 'undo-enable')).get()!.status).toBe('enabled')
  })

  it('MCP: save_plugin_settings then undo_change restores prior doc', async () => {
    const w = await world()
    await callOperation(w.ctx, w.agent, 'install_plugin', { files: noteFiles('undo-settings', true), reason: REASON })
    await callOperation(w.ctx, w.agent, 'save_plugin_settings', {
      plugin_id: 'undo-settings',
      settings: { greeting: 'Undone' },
      reason: REASON,
    })
    expect(
      (w.ctx.db.select().from(pluginSettings).where(and(eq(pluginSettings.siteId, w.ctx.siteId), eq(pluginSettings.pluginId, 'undo-settings'))).get()!.doc as { greeting?: string })
        .greeting,
    ).toBe('Undone')
    const row = lastSnapshot(w.ctx, 'save_plugin_settings')
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Restore settings.' })
    const doc = w.ctx.db
      .select()
      .from(pluginSettings)
      .where(and(eq(pluginSettings.siteId, w.ctx.siteId), eq(pluginSettings.pluginId, 'undo-settings')))
      .get()?.doc as { greeting?: string } | undefined
    expect(doc?.greeting ?? 'Hi').not.toBe('Undone')
  })

  it('GUI: remove_plugin then admin undo restores the package', async () => {
    const w = await world()
    await callOperation(w.ctx, w.agent, 'install_plugin', { files: noteFiles('undo-remove'), reason: REASON })
    await invoke(w.ctx, guiPrincipal(w.admin), 'remove_plugin', { plugin_id: 'undo-remove' })
    expect(w.ctx.db.select().from(plugins).where(eq(plugins.pluginId, 'undo-remove')).get()).toBeUndefined()
    const row = lastSnapshot(w.ctx, 'remove_plugin')
    expect(row).toBeTruthy()
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Put the plugin back.' })
    expect(w.ctx.db.select().from(plugins).where(eq(plugins.pluginId, 'undo-remove')).get()?.status).toBe('enabled')
  })

  it('GUI: set_component_style then admin undo restores prior CSS', async () => {
    const w = await world()
    await invoke(w.ctx, guiPrincipal(w.admin), 'set_component_style', { type: 'Quote', css: '.undo-quote { color: red; }' })
    const row = lastSnapshot(w.ctx, 'set_component_style')
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: row.id, reason: 'Clear the quote style.' })
    await drain(w)
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')
  })
})
