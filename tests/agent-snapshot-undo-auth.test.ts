// ADR 0029: undo re-checks the ORIGINAL write under the undoer's principal, not only undo_change / ownership.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes, sites } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { updateUser } from '../server/services/users'
import { AppError } from '../server/services/errors'
import { authenticateAgent, updateAgentToken } from '../server/services/agent/tokens'
import { callOperation, code, drain, SIGNUP, world } from './agent-helpers'
import { readSettings } from '../shared/settings'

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

describe('snapshot undo authorizes the original op (ADR 0029)', () => {
  it('publisher GUI cannot admin-undo an admin settings snapshot', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'update_settings', { titlePattern: '%s · Auth gate' })
    const row = lastSnapshot(w.ctx, 'update_settings')
    await expect(
      invoke(w.ctx, guiPrincipal(w.publisher), 'admin_undo_agent_change', {
        change_id: row.id,
        reason: 'Publisher trying to undo admin settings.',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('published')
  })

  it('after demotion, the former admin token cannot undo its own settings snapshot', async () => {
    // Ownership alone used to be enough; the original op (update_settings) needs settings.manage.
    const w = await world()
    callOperation(w.ctx, w.agent, 'update_settings', {
      patch: { titlePattern: '%s · Before demotion' },
      reason: REASON,
    })
    const row = lastSnapshot(w.ctx, 'update_settings')
    expect(row.tokenId).toBe(w.tokenId)

    // Demote the token owner so they keep the change but lose settings.manage.
    updateUser(w.ctx, w.admin2, w.admin.id, { role: 'publisher' })
    const demoted = authenticateAgent(w.ctx, w.secret, null)
    expect(demoted.actor.role).toBe('publisher')

    expect(await code(() => callOperation(w.ctx, demoted, 'undo_change', { change_id: row.id, reason: 'Try to put settings back.' }))).toBe(
      'forbidden',
    )
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, row.id)).get()!.status).toBe('published')
    const settings = readSettings(w.ctx.db.select().from(sites).where(eq(sites.id, w.ctx.siteId)).get()!.settings)
    expect(settings.titlePattern).toBe('%s · Before demotion')
  })

  it('publisher actor cannot undoSnapshotChange an admin update_settings even if handed the row', async () => {
    const w = await world()
    invoke(w.ctx, guiPrincipal(w.admin), 'update_settings', { titlePattern: '%s · Direct' })
    const row = lastSnapshot(w.ctx, 'update_settings')
    const { undoSnapshotChange } = await import('../server/services/agent/snapshot-changes')
    await expect(undoSnapshotChange(w.ctx, row, { reason: 'Publisher handed the row.', actor: w.publisher })).rejects.toBeInstanceOf(AppError)
    await expect(undoSnapshotChange(w.ctx, row, { reason: 'Publisher handed the row.', actor: w.publisher })).rejects.toMatchObject({
      code: 'forbidden',
    })
  })
})

describe('content undo authorizes the original write (ADR 0029)', () => {
  it('refuses undo when the token later denies the original action (even if undo_change is allowed)', async () => {
    const w = await world()
    const made = callOperation(w.ctx, w.agent, 'remove_link', {
      url: SIGNUP,
      everywhere: true,
      skip_unremovable: false,
      reason: REASON,
    }) as { change: { id: string } }
    callOperation(w.ctx, w.agent, 'publish_change', { change_id: made.change.id })
    await drain(w)

    // Narrow the token after the fact: may still call undo_change, but not remove_link.
    updateAgentToken(w.ctx, w.admin, w.tokenId, {
      rules: [{ label: 'No remove_link', actions: ['remove_link'], result: 'deny' }],
    })
    const narrowed = authenticateAgent(w.ctx, w.secret, null)
    expect(await code(() => callOperation(w.ctx, narrowed, 'undo_change', { change_id: made.change.id, reason: 'Put the link back.' }))).toBe(
      'rule_denied',
    )
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, made.change.id)).get()!.status).toBe('published')
  })

  it('after demotion to publisher, cannot undo a content change that touched a menu', async () => {
    // sitePart.edit is editor+; publishers keep page.edit but lose menus.
    const w = await world()
    const made = callOperation(w.ctx, w.agent, 'remove_link', {
      url: SIGNUP,
      everywhere: true,
      skip_unremovable: false,
      reason: REASON,
    }) as { change: { id: string } }
    callOperation(w.ctx, w.agent, 'publish_change', { change_id: made.change.id })
    await drain(w)

    updateUser(w.ctx, w.admin2, w.admin.id, { role: 'publisher' })
    const demoted = authenticateAgent(w.ctx, w.secret, null)
    expect(demoted.actor.role).toBe('publisher')
    expect(await code(() => callOperation(w.ctx, demoted, 'undo_change', { change_id: made.change.id, reason: 'Put the menu back.' }))).toBe(
      'forbidden',
    )
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, made.change.id)).get()!.status).toBe('published')
  })
})

describe('rollback_site authorizes site.rollback', () => {
  it('publisher cannot roll the site back', async () => {
    const w = await world()
    const listed = callOperation(w.ctx, w.agent, 'list_releases', {}) as { items: { id: string }[] }
    // Admin token can list; demote and try rollback.
    updateUser(w.ctx, w.admin2, w.admin.id, { role: 'publisher' })
    const demoted = authenticateAgent(w.ctx, w.secret, null)
    const releaseId = listed.items[0]?.id
    expect(releaseId).toBeTruthy()
    expect(
      await code(() =>
        callOperation(w.ctx, demoted, 'rollback_site', { release_id: releaseId!, reason: 'Publisher trying to roll back.' }),
      ),
    ).toBe('forbidden')
  })
})

