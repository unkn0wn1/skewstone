// Page history is the same tools for a token and a session (ADR 0005).
// get_page_version is a page.read read. checkpoint_page is exempt: additive history, nothing published.
// restore_page_from_bin undoes the delete_page snapshot. undo_change does not cover it: that op only
// undoes a change the caller owns, and bin Restore finds the row from the page id.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { changes, pages, versions } from '../server/db/schema'
import { operationRight } from '../server/services/agent/discovery'
import { GUI_ONLY_OPERATIONS, OPERATION_BY_NAME, guiPrincipal, invoke } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { createPage, requirePage } from '../server/services/pages'
import { addToken, callOperation, code, world, type World } from './agent-helpers'

const REASON = 'The owner asked for this.'

function call(w: World, name: string, input: Record<string, unknown>, agent = w.agent) {
  return callOperation(w.ctx, agent, name, input)
}

function stripNotice(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const { site_content_notice: _notice, ...rest } = value as Record<string, unknown>
  return rest
}

function changeCount(w: World) {
  return w.ctx.db.select().from(changes).all().length
}

describe('page history on MCP uses the same gate as the builder', () => {
  it('reads a version, checkpoints without a change row, and restores by undoing delete_page', async () => {
    const read = OPERATION_BY_NAME.get('get_page_version')!
    expect(read.level).toBe('read')
    expect(operationRight(read)).toBe('page.read')
    expect(read.undo).toBeUndefined()
    const checkpoint = OPERATION_BY_NAME.get('checkpoint_page')!
    expect(checkpoint.undo?.kind).toBe('exempt')
    expect(operationRight(checkpoint)).toBe('page.edit')
    const restore = OPERATION_BY_NAME.get('restore_page_from_bin')!
    expect(restore.undo?.kind).toBe('exempt')
    expect(operationRight(restore)).toBe('page.restoreFromBin')
    const guiOnly = new Set(GUI_ONLY_OPERATIONS.map((o) => o.name))
    for (const name of ['get_page_version', 'checkpoint_page', 'restore_page_from_bin']) expect(guiOnly.has(name), name).toBe(false)

    const w = await world()
    const publisher = addToken(w, { name: 'Publisher history', access: 'draft', ownerUserId: w.publisher.id })
    const versionId = requirePage(w.ctx, w.pageId).publishedVersionId!
    const tokenRead = stripNotice(call(w, 'get_page_version', { page_id: w.pageId, version_id: versionId }, publisher.agent))
    const sessionRead = invoke(w.ctx, guiPrincipal(w.publisher), 'get_page_version', { page_id: w.pageId, version_id: versionId })
    expect(tokenRead).toEqual(sessionRead)

    const tokenPage = createPage(w.ctx, w.publisher, { title: 'Token checkpoint', template: 'standard', slug: `tok-cp-${Date.now()}` }).page
    const sessionPage = createPage(w.ctx, w.publisher, { title: 'Session checkpoint', template: 'standard', slug: `ses-cp-${Date.now()}` }).page
    const before = changeCount(w)
    const tokenCp = stripNotice(call(w, 'checkpoint_page', { page_id: tokenPage.id, summary: 'Before the fair', reason: REASON }, publisher.agent)) as { versionId: string }
    const sessionCp = invoke(w.ctx, guiPrincipal(w.publisher), 'checkpoint_page', { page_id: sessionPage.id, summary: 'Before the fair' }) as { versionId: string }
    expect(changeCount(w)).toBe(before)
    for (const id of [tokenCp.versionId, sessionCp.versionId]) {
      expect(w.ctx.db.select().from(versions).where(eq(versions.id, id)).get()).toMatchObject({ kind: 'checkpoint', summary: 'Before the fair', sealed: true })
    }

    const tokenBin = createPage(w.ctx, w.publisher, { title: 'Token bin', template: 'standard', slug: `tok-bin-${Date.now()}` }).page
    const sessionBin = createPage(w.ctx, w.publisher, { title: 'Session bin', template: 'standard', slug: `ses-bin-${Date.now()}` }).page
    call(w, 'delete_page', { page_id: tokenBin.id, reason: REASON }, publisher.agent)
    invoke(w.ctx, guiPrincipal(w.publisher), 'delete_page', { page_id: sessionBin.id })
    const tokenDelete = w.ctx.db.select().from(changes).all().filter((r) => (r.snapshot as { op?: string; before?: { pageId?: string } } | null)?.before?.pageId === tokenBin.id).at(-1)!
    const sessionDelete = w.ctx.db.select().from(changes).all().filter((r) => (r.snapshot as { op?: string; before?: { pageId?: string } } | null)?.before?.pageId === sessionBin.id).at(-1)!

    const tokenBack = stripNotice(await call(w, 'restore_page_from_bin', { page_id: tokenBin.id, reason: REASON }, publisher.agent)) as { ok: boolean; moved: boolean; page: { id: string; deletedAt: string | null } }
    const sessionBack = (await invoke(w.ctx, guiPrincipal(w.publisher), 'restore_page_from_bin', { page_id: sessionBin.id })) as { ok: boolean; moved: boolean; page: { id: string; deletedAt: string | null } }
    expect(tokenBack).toMatchObject({ ok: true, moved: false, page: { id: tokenBin.id, deletedAt: null } })
    expect(sessionBack).toMatchObject({ ok: true, moved: false, page: { id: sessionBin.id, deletedAt: null } })
    expect(requirePage(w.ctx, tokenBin.id).deletedAt).toBeNull()
    expect(requirePage(w.ctx, sessionBin.id).deletedAt).toBeNull()
    for (const original of [tokenDelete, sessionDelete]) {
      expect(w.ctx.db.select().from(changes).where(eq(changes.id, original.id)).get()!.status).toBe('undone')
      const undo = w.ctx.db.select().from(changes).all().find((r) => r.undoOf === original.id)!
      expect(undo.kind).toBe('snapshot')
      expect((undo.snapshot as { op?: string }).op).toBe('delete_page')
    }
  })

  it('denies a role-none token with the same error a role-none session gets', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Publisher history', access: 'draft', ownerUserId: w.publisher.id })
    const noneAgent = { ...publisher.agent, actor: { ...publisher.agent.actor, role: 'none' as const, isOperator: false } }
    const session = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const versionId = requirePage(w.ctx, w.pageId).publishedVersionId!

    async function failure(fn: () => unknown) {
      try {
        await fn()
        return null
      } catch (e) {
        return e
      }
    }

    const tokenRead = await failure(() => call(w, 'get_page_version', { page_id: w.pageId, version_id: versionId }, noneAgent))
    const sessionRead = await failure(() => invoke(w.ctx, guiPrincipal(session), 'get_page_version', { page_id: w.pageId, version_id: versionId }))
    expect(tokenRead).toBeInstanceOf(AppError)
    expect((tokenRead as AppError).code).toBe('forbidden')
    expect((tokenRead as AppError).message).toBe((sessionRead as AppError).message)

    const tokenCp = await failure(() => call(w, 'checkpoint_page', { page_id: w.pageId, summary: 'Nope', reason: REASON }, noneAgent))
    const sessionCp = await failure(() => invoke(w.ctx, guiPrincipal(session), 'checkpoint_page', { page_id: w.pageId, summary: 'Nope' }))
    expect((tokenCp as AppError).code).toBe('forbidden')
    expect((tokenCp as AppError).message).toBe((sessionCp as AppError).message)

    const { page } = createPage(w.ctx, w.publisher, { title: 'Stay binned', template: 'standard', slug: `stay-${Date.now()}` })
    call(w, 'delete_page', { page_id: page.id, reason: REASON }, publisher.agent)
    const tokenRestore = await failure(() => call(w, 'restore_page_from_bin', { page_id: page.id, reason: REASON }, noneAgent))
    const sessionRestore = await failure(() => invoke(w.ctx, guiPrincipal(session), 'restore_page_from_bin', { page_id: page.id }))
    expect((tokenRestore as AppError).code).toBe('forbidden')
    expect((tokenRestore as AppError).message).toBe((sessionRestore as AppError).message)
    expect(w.ctx.db.select().from(pages).where(eq(pages.id, page.id)).get()!.deletedAt).toBeTruthy()
    expect(await code(() => call(w, 'get_page_version', { page_id: w.pageId, version_id: 'ver_missing' }, noneAgent))).toBe('forbidden')
  })
})
