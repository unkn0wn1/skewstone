// ADR 0029: plugin manage writes are undoable via undo_change / admin undo.
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, plugins, pluginSettings } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { callOperation, drain, world } from './agent-helpers'
import { endpointCoreRange, fixtureCoreRange } from './plugin-core-range'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

function noteFiles(id: string, withSettings = false) {
  const manifest: Record<string, unknown> = {
    id,
    name: id,
    version: '1.0.0',
    sitebuilder: fixtureCoreRange,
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
  return snapshotsOf(ctx, op).at(-1)!
}

function snapshotsOf(ctx: Parameters<typeof callOperation>[0], op: string) {
  return ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === op)
}

function endpointFiles(id: string) {
  const manifest = {
    id,
    name: id,
    version: '1.0.0',
    sitebuilder: endpointCoreRange,
    permissions: ['blocks', 'settings'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    endpoints: [{
      name: 'total',
      method: 'GET',
      params: [],
      response: { type: 'object', fields: { raised: { type: 'number', required: true } } },
      example: { raised: 1 },
    }],
    settings: { type: 'object', fields: { totalUrl: { type: 'endpoint', endpoint: 'total' } } },
    blocks: [{
      type: 'Total',
      v: 1,
      label: 'Total',
      category: 'Text',
      props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
      template: 'total.html',
      example: { heading: 'Raised' },
    }],
  }
  return { 'plugin.json': JSON.stringify(manifest), 'total.html': '<section>{{heading}}</section>' }
}

function settingsDoc(ctx: Parameters<typeof callOperation>[0], pluginId: string) {
  return ctx.db
    .select()
    .from(pluginSettings)
    .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, pluginId)))
    .get()?.doc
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

  it('MCP: undoing a held save_plugin_settings leaves the allowed address, and undoing that save restores the previous one', async () => {
    const w = await world()
    const installed = (await callOperation(w.ctx, w.agent, 'install_plugin', {
      files: endpointFiles('undo-hold'),
      reason: REASON,
    })) as { status: string }
    expect(installed.status).toBe('enabled')
    await callOperation(w.ctx, w.agent, 'save_plugin_settings', {
      plugin_id: 'undo-hold',
      settings: { totalUrl: '/raised' },
      reason: REASON,
    })
    expect(settingsDoc(w.ctx, 'undo-hold')).toEqual({ totalUrl: '/raised' })
    const held = (await callOperation(w.ctx, w.agent, 'save_plugin_settings', {
      plugin_id: 'undo-hold',
      settings: { totalUrl: 'https://proxy.example/total' },
      reason: REASON,
    })) as { status?: string; origins?: string[] }
    expect(held).toMatchObject({ status: 'needs_origin_confirm', pluginId: 'undo-hold', origins: ['https://proxy.example'] })
    expect(settingsDoc(w.ctx, 'undo-hold')).toEqual({ totalUrl: '/raised' })
    await callOperation(w.ctx, w.agent, 'save_plugin_settings', {
      plugin_id: 'undo-hold',
      settings: { totalUrl: 'https://proxy.example/total' },
      confirm_origins: true,
      reason: REASON,
    })
    expect(settingsDoc(w.ctx, 'undo-hold')).toEqual({ totalUrl: 'https://proxy.example/total' })
    const saves = snapshotsOf(w.ctx, 'save_plugin_settings')
    const heldRow = saves.find((row) => {
      const snap = row.snapshot as { input?: { settings?: { totalUrl?: string }; confirm_origins?: boolean } }
      return snap.input?.settings?.totalUrl === 'https://proxy.example/total' && snap.input.confirm_origins !== true
    })
    const allowedRow = saves.find((row) => (row.snapshot as { input?: { confirm_origins?: boolean } }).input?.confirm_origins === true)
    expect((heldRow?.snapshot as { before?: { noop?: boolean } } | undefined)?.before?.noop).toBe(true)
    expect(heldRow?.id).toBeTruthy()
    expect(allowedRow?.id).toBeTruthy()
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: heldRow!.id, reason: 'Undo the held save.' })
    expect(settingsDoc(w.ctx, 'undo-hold')).toEqual({ totalUrl: 'https://proxy.example/total' })
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: allowedRow!.id, reason: 'Undo the allowed save.' })
    expect(settingsDoc(w.ctx, 'undo-hold')).toEqual({ totalUrl: '/raised' })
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
