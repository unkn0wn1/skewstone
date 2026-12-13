import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { changes, embeds, memoryEntries } from '../server/db/schema'
import { GUI_ONLY_OPERATIONS, OPERATION_BY_NAME } from '../server/services/agent/operations'
import { operationRight } from '../server/services/agent/discovery'
import { guiPrincipal } from '../server/services/agent/principal'
import { AppError } from '../server/services/errors'
import { newId } from '../shared/ids'
import { addToken, callOperation, world, type World } from './agent-helpers'
import { invoke } from '../server/services/agent/operations'

const REASON = 'The owner asked for this in chat.'

function none(agent: World['agent']) {
  return { ...agent, actor: { ...agent.actor, role: 'none' as const, isOperator: false } }
}

describe('builder screens share one function', () => {
  it('the screens are shared reads, gated like the builder', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Publisher screens', access: 'draft', ownerUserId: w.publisher.id })
    const editor = addToken(w, { name: 'Editor screens', access: 'draft', ownerUserId: w.editor.id })
    for (const name of ['list_templates', 'list_template_versions', 'list_component_styles', 'embed_screen', 'plugin_catalog', 'get_agent_alerts', 'list_ai_models'] as const) {
      expect(OPERATION_BY_NAME.get(name), name).toBeTruthy()
      expect(GUI_ONLY_OPERATIONS.some((g) => g.name === name), name).toBe(false)
    }
    expect(operationRight(OPERATION_BY_NAME.get('list_templates')!)).toBe('template.read')
    expect(operationRight(OPERATION_BY_NAME.get('list_component_styles')!)).toBe('template.edit')
    expect(operationRight(OPERATION_BY_NAME.get('embed_screen')!)).toBe('embed.read')
    expect(operationRight(OPERATION_BY_NAME.get('plugin_catalog')!)).toBeNull()
    expect(operationRight(OPERATION_BY_NAME.get('accept_memory')!)).toBeNull()
    expect(operationRight(OPERATION_BY_NAME.get('install_plugin_archive')!)).toBe('plugin.install')

    const templates = callOperation(w.ctx, publisher.agent, 'list_templates', {}) as { items: unknown[]; site_content_notice?: string }
    delete templates.site_content_notice
    expect(templates).toEqual(invoke(w.ctx, guiPrincipal(w.publisher), 'list_templates', {}))
    const typeId = (templates.items[0] as { id: string }).id
    const versions = callOperation(w.ctx, publisher.agent, 'list_template_versions', { template_id: typeId }) as { site_content_notice?: string }
    delete versions.site_content_notice
    expect(versions).toEqual(invoke(w.ctx, guiPrincipal(w.publisher), 'list_template_versions', { template_id: typeId }))

    const styles = callOperation(w.ctx, editor.agent, 'list_component_styles', {}) as { site_content_notice?: string }
    delete styles.site_content_notice
    expect(styles).toEqual(invoke(w.ctx, guiPrincipal(w.editor), 'list_component_styles', {}))
    const styleDeny = none(publisher.agent)
    const denied = async (run: () => unknown) => {
      try {
        await run()
        return 'ok'
      } catch (e) {
        return e instanceof AppError ? `${e.code}:${e.message}` : String(e)
      }
    }
    const nobody = guiPrincipal({ id: publisher.agent.actor.id, role: 'none', isOperator: false })
    expect(await denied(() => callOperation(w.ctx, styleDeny, 'list_component_styles', {}))).toBe(await denied(() => invoke(w.ctx, nobody, 'list_component_styles', {})))

    const screen = callOperation(w.ctx, publisher.agent, 'embed_screen', {}) as { site_content_notice?: string }
    delete screen.site_content_notice
    expect(screen).toEqual(invoke(w.ctx, guiPrincipal(w.publisher), 'embed_screen', {}))

    const catalog = callOperation(w.ctx, none(publisher.agent), 'plugin_catalog', {}) as { site_content_notice?: string }
    delete catalog.site_content_notice
    expect(catalog).toEqual(invoke(w.ctx, guiPrincipal({ id: publisher.agent.actor.id, role: 'none', isOperator: false }), 'plugin_catalog', {}))

    const alerts = callOperation(w.ctx, w.agent, 'get_agent_alerts', {}) as { site_content_notice?: string }
    delete alerts.site_content_notice
    expect(alerts).toEqual(invoke(w.ctx, guiPrincipal(w.admin), 'get_agent_alerts', {}))
    expect(await denied(() => callOperation(w.ctx, styleDeny, 'get_agent_alerts', {}))).toBe(await denied(() => invoke(w.ctx, nobody, 'get_agent_alerts', {})))

    const models = await callOperation(w.ctx, w.agent, 'list_ai_models', {}) as { site_content_notice?: string }
    delete models.site_content_notice
    expect(models).toEqual(await invoke(w.ctx, guiPrincipal(w.admin), 'list_ai_models', {}))
  })

  it('a token and a session archive, accept, and fail the same way', async () => {
    const w = await world()
    const editor = addToken(w, { name: 'Editor writes', access: 'draft', ownerUserId: w.editor.id })
    const made = (name: string) => callOperation(w.ctx, editor.agent, 'create_embed', {
      provider: 'tally', name, config: { formId: name }, reason: REASON,
    }) as { id: string }
    const a = made('tokenform')
    const b = made('sessionform')
    const archived = callOperation(w.ctx, editor.agent, 'archive_embed', { embed_id: a.id, reason: REASON }) as { site_content_notice?: string }
    delete archived.site_content_notice
    expect(archived).toEqual(invoke(w.ctx, guiPrincipal(w.editor), 'archive_embed', { embed_id: b.id }))
    expect(w.ctx.db.select().from(embeds).where(eq(embeds.id, a.id)).get()!.archivedAt).toBeTruthy()
    const archivedRow = w.ctx.db.select().from(changes).where(eq(changes.kind, 'snapshot')).all()
      .filter((r) => (r.snapshot as { op?: string } | null)?.op === 'archive_embed').at(-1)
    expect(archivedRow?.kind).toBe('snapshot')

    const note = (text: string) => {
      const id = newId('memory', w.ctx.now().getTime())
      w.ctx.db.insert(memoryEntries).values({
        id, siteId: w.ctx.siteId, scope: 'user', userId: w.publisher.id, text, state: 'proposed',
        createdBy: w.publisher.id, createdAt: w.ctx.now().toISOString(),
      }).run()
      return id
    }
    const publisher = addToken(w, { name: 'Publisher notes', access: 'draft', ownerUserId: w.publisher.id })
    const left = note('Bring a coat.')
    const right = note('Bring a hat.')
    callOperation(w.ctx, publisher.agent, 'accept_memory', { memory_id: left, reason: REASON })
    invoke(w.ctx, guiPrincipal(w.publisher), 'accept_memory', { memory_id: right })
    expect(w.ctx.db.select().from(memoryEntries).where(eq(memoryEntries.id, left)).get()!.state).toBe('active')
    expect(w.ctx.db.select().from(memoryEntries).where(eq(memoryEntries.id, right)).get()!.state).toBe('active')

    const deny = async (run: () => unknown) => {
      try {
        await run()
        return null
      } catch (e) {
        return e instanceof AppError ? `${e.code}:${e.message}` : String(e)
      }
    }
    const junk = { archive_base64: 'bm90IGFuIGFyY2hpdmU=', reason: REASON }
    expect(await deny(() => callOperation(w.ctx, editor.agent, 'install_plugin_archive', junk))).toBe(
      await deny(() => invoke(w.ctx, guiPrincipal(w.editor), 'install_plugin_archive', { archive: Buffer.from('not an archive') })),
    )
    expect(await deny(() => callOperation(w.ctx, w.agent, 'test_agent_alerts', { reason: REASON }))).toBe(
      await deny(() => invoke(w.ctx, guiPrincipal(w.admin), 'test_agent_alerts', {})),
    )
    expect(await deny(() => callOperation(w.ctx, w.agent, 'update_backup_settings', { encrypt: true, reason: REASON }))).toBe(
      await deny(() => invoke(w.ctx, guiPrincipal(w.admin), 'update_backup_settings', { encrypt: true })),
    )
  })
})
