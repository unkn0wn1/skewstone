// Site voice is a settings field every agent reads. soul.md stays with the built-in assistant.
import { eq } from 'drizzle-orm'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { operationRight } from '../server/services/agent/discovery'
import { handleRpc, toolGroup, type RpcRequest } from '../server/services/agent/mcp'
import { getSite } from '../server/services/agent/gateway'
import { OPERATION_BY_NAME, guiPrincipal, invoke, toolDescription } from '../server/services/agent/operations'
import { startAiSession } from '../server/services/ai'
import { buildTurnMessages } from '../server/services/ai-context'
import { changes, sites } from '../server/db/schema'
import { createPage } from '../server/services/pages'
import { pageBriefSystem } from '../server/services/page-brief'
import { readSettings } from '../shared/settings'
import { SITE_VOICE_MAX_CHARS, SITE_VOICE_UNSET, siteVoiceForAgents } from '../shared/site-voice'
import { addToken, callOperation, code, world, type World } from './agent-helpers'

const REASON = 'The owner asked for this house style.'
const HOUSE = 'British spelling. Say supporters, not donors.'
const PERSONALITY = 'Talk to the owner like a colleague who is in a hurry. PERSONALITY-MARKER.'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

let sqlite: { close: () => void } | undefined

afterEach(() => {
  sqlite?.close()
  sqlite = undefined
})

function keep(w: World) {
  sqlite = w.sqlite
  return w
}

function storedVoice(w: World): string | null {
  return readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings).siteVoice
}

function readResource(w: World, uri: string): string {
  const read = handleRpc(w.ctx, w.agent, rpc('resources/read', { uri })) as { result?: { contents: { text: string }[] }; error?: { code: number } }
  return read.result?.contents[0]?.text ?? ''
}

describe('outside agents read site voice and not the personality', () => {
  it('lists site voice, refuses the old soul resource, and does not put soul.md on get_site', async () => {
    const w = keep(await world())
    callOperation(w.ctx, w.agent, 'update_soul', { text: PERSONALITY, reason: REASON })
    const site = getSite(w.ctx, w.agent) as { personality?: string; site_voice: string }
    expect(site).not.toHaveProperty('personality')
    expect(site.site_voice).toBe(siteVoiceForAgents(null))
    expect(site.site_voice).toContain(SITE_VOICE_UNSET)
    expect(site.site_voice).not.toContain('PERSONALITY-MARKER')
    expect(site.site_voice).not.toContain('<!--')

    const uris = (handleRpc(w.ctx, w.agent, rpc('resources/list')) as { result: { resources: { uri: string }[] } }).result.resources.map((r) => r.uri)
    expect(uris).toContain('sitebuilder://site-voice')
    expect(uris).not.toContain('sitebuilder://soul')
    expect(readResource(w, 'sitebuilder://site-voice')).toBe(site.site_voice)
    expect((handleRpc(w.ctx, w.agent, rpc('resources/read', { uri: 'sitebuilder://soul' })) as { error: { code: number } }).error.code).toBe(-32002)

    callOperation(w.ctx, w.agent, 'update_site_voice', { text: HOUSE, reason: REASON })
    const after = getSite(w.ctx, w.agent) as { site_voice: string }
    expect(after.site_voice).toContain(HOUSE)
    expect(after.site_voice).toContain("Write the site's words like this.")
    expect(after.site_voice).not.toContain('No house style is set.')
    expect(after.site_voice).not.toContain('PERSONALITY-MARKER')
    expect(readResource(w, 'sitebuilder://site-voice')).toBe(after.site_voice)
  })
})

describe('reading site voice', () => {
  it('a read-only token gets the text, and an editor draft token cannot change it', async () => {
    const w = keep(await world())
    const readOp = OPERATION_BY_NAME.get('get_site_voice')!
    const siteOp = OPERATION_BY_NAME.get('get_site')!
    expect(readOp.level).toBe('read')
    expect(readOp.action).toBeUndefined()
    expect(toolGroup(readOp)).toBe('site_admin')
    expect(operationRight(readOp)).toBe(operationRight(siteOp))
    expect(toolDescription(readOp)).toContain('Read-only tokens too.')
    expect(toolDescription(readOp)).not.toContain('manage_settings')

    callOperation(w.ctx, w.agent, 'update_site_voice', { text: HOUSE, reason: REASON })
    const reader = addToken(w, { name: 'Read only voice', access: 'read', ownerUserId: w.publisher.id })
    expect(callOperation(w.ctx, reader.agent, 'get_site_voice', {})).toMatchObject({ text: HOUSE, isUnset: false })
    expect((getSite(w.ctx, reader.agent) as { site_voice: string }).site_voice).toContain(HOUSE)

    const editor = addToken(w, { name: 'Editor draft voice', access: 'draft', ownerUserId: w.editor.id })
    expect(callOperation(w.ctx, editor.agent, 'get_site_voice', {})).toMatchObject({ text: HOUSE })
    expect(await code(() => callOperation(w.ctx, editor.agent, 'update_site_voice', { text: 'nope', reason: REASON }))).toBe('forbidden')
    expect(storedVoice(w)).toBe(HOUSE)

    const denied = addToken(w, { name: 'No settings', access: 'draft', rules: [{ label: 'No settings', actions: ['manage_settings'], result: 'deny' }] })
    expect(callOperation(w.ctx, denied.agent, 'get_site_voice', {})).toMatchObject({ text: HOUSE })
    expect(await code(() => callOperation(w.ctx, denied.agent, 'update_site_voice', { text: 'nope', reason: REASON }))).toBe('rule_denied')

    expect(invoke(w.ctx, guiPrincipal(w.publisher), 'get_site_voice', {})).toMatchObject({ text: HOUSE })
    expect(readFileSync(new URL('../app/utils/settings-areas.ts', import.meta.url), 'utf8')).toMatch(/to: '\/settings\/site-voice'[^}]*need: 'settings\.manage'/)
  })
})

describe('editing site voice', () => {
  it('uses the same role as update_settings, and undo restores the previous text', async () => {
    const w = keep(await world())
    const editor = addToken(w, { name: 'Editor voice', access: 'draft', ownerUserId: w.editor.id })
    const publisher = addToken(w, { name: 'Publisher voice', access: 'draft', ownerUserId: w.publisher.id })
    expect(await code(() => callOperation(w.ctx, editor.agent, 'update_settings', { patch: { name: 'Nope' }, reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(w.ctx, editor.agent, 'update_site_voice', { text: HOUSE, reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(w.ctx, publisher.agent, 'update_site_voice', { text: HOUSE, reason: REASON }))).toBe('forbidden')
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.editor), 'update_site_voice', { text: HOUSE }))).toBe('forbidden')
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.publisher), 'update_site_voice', { text: HOUSE }))).toBe('forbidden')
    expect(storedVoice(w)).toBeNull()

    const saved = callOperation(w.ctx, w.agent, 'update_site_voice', { text: `  ${HOUSE}  `, reason: REASON }) as { length: number; is_unset: boolean }
    expect(saved).toMatchObject({ length: HOUSE.length, is_unset: false, limit: SITE_VOICE_MAX_CHARS })
    expect(storedVoice(w)).toBe(HOUSE)
    const row = w.ctx.db.select().from(changes).where(eq(changes.kind, 'snapshot')).all().filter((r) => (r.snapshot as { op?: string } | null)?.op === 'update_site_voice').at(-1)!
    expect((row.snapshot as { before: { siteVoice: string | null } }).before.siteVoice).toBeNull()
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Put the house style back.' })
    expect(storedVoice(w)).toBeNull()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('undone')

    callOperation(w.ctx, w.agent, 'update_site_voice', { text: HOUSE, reason: REASON })
    expect(await code(() => callOperation(w.ctx, w.agent, 'update_site_voice', { text: 'a'.repeat(SITE_VOICE_MAX_CHARS + 1), reason: REASON }))).toBe('validation_failed')
    expect(storedVoice(w)).toBe(HOUSE)
    const viaGui = invoke(w.ctx, guiPrincipal(w.admin), 'update_site_voice', { text: 'Plain English. No invented figures.' }) as { text: string; isUnset: boolean }
    expect(viaGui).toMatchObject({ text: 'Plain English. No invented figures.', isUnset: false })
    const guiRow = w.ctx.db.select().from(changes).where(eq(changes.kind, 'snapshot')).all().filter((r) => (r.snapshot as { op?: string } | null)?.op === 'update_site_voice').at(-1)!
    await invoke(w.ctx, guiPrincipal(w.admin), 'admin_undo_agent_change', { change_id: guiRow.id, reason: 'Restore the house style.' })
    expect(storedVoice(w)).toBe(HOUSE)
  })
})

describe('the built-in assistant still gets soul.md', () => {
  it('puts the personality and the site voice in the assistant and the page planner', async () => {
    const w = keep(await world())
    callOperation(w.ctx, w.agent, 'update_soul', { text: PERSONALITY, reason: REASON })
    callOperation(w.ctx, w.agent, 'update_site_voice', { text: HOUSE, reason: REASON })
    const { page } = createPage(w.ctx, w.admin, { title: 'About', template: 'standard' })
    const session = startAiSession(w.ctx, w.admin, { taskType: 'page_edit', targetId: page.id })
    const system = buildTurnMessages(w.ctx, w.admin, session, [], 'Hello')[0]!.content!
    expect(system).toContain('PERSONALITY-MARKER')
    expect(system).toContain('Site personality')
    expect(system).toContain(HOUSE)
    expect(system).toContain("Write the site's words like this.")
    expect(system.indexOf('Site personality')).toBeLessThan(system.indexOf("Write the site's words like this."))

    const brief = pageBriefSystem(w.ctx, { templates: ['standard'], embeds: [] }, [], 0)
    expect(brief).toContain('PERSONALITY-MARKER')
    expect(brief).toContain(HOUSE)
    expect(brief).toContain('The reply is still a single JSON object.')
    expect(getSite(w.ctx, w.agent).site_voice).not.toContain('PERSONALITY-MARKER')
  })
})
