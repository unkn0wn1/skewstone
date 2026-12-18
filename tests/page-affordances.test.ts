// Take offline and Delete come back on the page the editor already loads.
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { pages } from '../server/db/schema'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { createUser } from '../server/services/auth'
import type { ActingAs } from '../server/services/context'
import { AppError } from '../server/services/errors'
import { runJobsOnce, type JobHandlers } from '../server/services/jobs'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { createPublishHandler } from '../server/services/publish'
import { publishPage } from '../server/services/publish-now'
import type { PageAffordances } from '../shared/capabilities'
import { setup } from './helpers'

const handlers: JobHandlers = {
  publish: createPublishHandler(),
  send_email: { run: () => ({ skipped: true }) },
  purge_cache: { run: () => ({ skipped: true }) },
}

const cancels = { cancelPublishSchedule: true, cancelUnpublishSchedule: true }
const offeredDelete: PageAffordances = { takeOffline: false, delete: true, deleteHint: null, schedulePublish: true, scheduleUnpublish: false, ...cancels }
const liveDelete: PageAffordances = { takeOffline: true, delete: false, deleteHint: 'Take it offline first.', schedulePublish: true, scheduleUnpublish: true, ...cancels }
const systemHidden: PageAffordances = { takeOffline: false, delete: false, deleteHint: null, schedulePublish: true, scheduleUnpublish: false, ...cancels }
const publishingHidden: PageAffordances = { takeOffline: false, delete: false, deleteHint: null, schedulePublish: false, scheduleUnpublish: false, ...cancels }

async function drain(ctx: ReturnType<typeof setup>['ctx']) {
  while (await runJobsOnce(ctx, handlers)) {}
}

async function codeOf(fn: () => unknown): Promise<string> {
  try {
    await fn()
    return 'ok'
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
}

function readAffordances(ctx: ReturnType<typeof setup>['ctx'], actor: ActingAs, pageId: string): PageAffordances {
  const body = invoke(ctx, guiPrincipal(actor), 'get_page', { page_id: pageId }) as { affordances: PageAffordances; page: { id: string } }
  return body.affordances
}

function draftPage(s: ReturnType<typeof setup>, slug: string) {
  return createPage(s.ctx, s.admin, { title: slug, template: 'standard', slug }).page
}

async function livePage(s: ReturnType<typeof setup>, slug: string) {
  const page = draftPage(s, slug)
  applyPageOps(s.ctx, s.admin, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Hello', attribution: 'A volunteer' } } }])
  publishPage(s.ctx, s.admin, page.id)
  await drain(s.ctx)
  return page.id
}

function markSystem(s: ReturnType<typeof setup>, pageId: string) {
  s.ctx.db.update(pages).set({ isSystem: true }).where(eq(pages.id, pageId)).run()
}

function people(s: ReturnType<typeof setup>) {
  const created = createUser(s.ctx, { email: 'op@example.org', name: 'Op', role: 'none', isOperator: true, password: 'a-long-test-password' })
  const operator: ActingAs = { id: created.user.id, role: created.user.role, isOperator: true }
  return { publisher: s.publisher, editor: s.editor, admin: s.admin, operator }
}

describe('page affordances', () => {
  it('offers Take offline on a live page, Delete once it is offline, and nothing on a system page or while publishing', async () => {
    const s = setup()
    const roles = people(s)
    const draft = draftPage(s, 'draft-page').id
    const offlineId = await livePage(s, 'offline-page')
    invoke(s.ctx, guiPrincipal(s.admin), 'unpublish_page', { page_id: offlineId })
    await drain(s.ctx)
    const live = await livePage(s, 'live-page')
    const systemDraft = draftPage(s, 'system-draft').id
    markSystem(s, systemDraft)
    const systemLive = await livePage(s, 'system-live')
    markSystem(s, systemLive)
    const publishing = await livePage(s, 'publishing-page')
    invoke(s.ctx, guiPrincipal(s.admin), 'unpublish_page', { page_id: publishing })

    expect(getPage(s.ctx, draft)).not.toHaveProperty('affordances')
    for (const [role, actor] of Object.entries(roles)) {
      expect(readAffordances(s.ctx, actor, draft), role).toEqual(offeredDelete)
      expect(readAffordances(s.ctx, actor, offlineId), role).toEqual(offeredDelete)
      expect(readAffordances(s.ctx, actor, live), role).toEqual(liveDelete)
      expect(readAffordances(s.ctx, actor, systemDraft), role).toEqual(systemHidden)
      expect(readAffordances(s.ctx, actor, systemLive), role).toEqual(systemHidden)
      expect(readAffordances(s.ctx, actor, publishing), role).toEqual(publishingHidden)
    }
  })

  it('publisher: Take offline is offered and unpublish_page is allowed; Delete on a live page is hidden though delete_page is allowed', async () => {
    const s = setup()
    const live = await livePage(s, 'pub-live')
    const alsoLive = await livePage(s, 'pub-live-too')
    expect(readAffordances(s.ctx, s.publisher, live)).toEqual(liveDelete)
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'unpublish_page', { page_id: live }))).toBe('ok')
    expect(readAffordances(s.ctx, s.publisher, alsoLive).delete).toBe(false)
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'delete_page', { page_id: alsoLive }))).toBe('ok')
  })

  it('editor: Delete is offered on a draft and delete_page is allowed', async () => {
    const s = setup()
    const draft = draftPage(s, 'editor-draft').id
    expect(readAffordances(s.ctx, s.editor, draft)).toEqual(offeredDelete)
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'delete_page', { page_id: draft }))).toBe('ok')
  })

  it('admin: a system page offers neither control and both writes are refused', async () => {
    const s = setup()
    const draft = draftPage(s, 'admin-system').id
    markSystem(s, draft)
    const live = await livePage(s, 'admin-system-live')
    markSystem(s, live)
    expect(readAffordances(s.ctx, s.admin, draft)).toEqual(systemHidden)
    expect(readAffordances(s.ctx, s.admin, live)).toEqual(systemHidden)
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'delete_page', { page_id: draft }))).toBe('invalid_state')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'unpublish_page', { page_id: live }))).toBe('invalid_state')
  })

  it('operator: a page being published offers neither control; unpublish_page is refused and delete_page is allowed', async () => {
    const s = setup()
    const { operator } = people(s)
    const publishing = await livePage(s, 'op-publishing')
    expect(readAffordances(s.ctx, operator, publishing)).toEqual(liveDelete)
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(operator), 'unpublish_page', { page_id: publishing }))).toBe('ok')
    expect(readAffordances(s.ctx, operator, publishing)).toEqual(publishingHidden)
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(operator), 'unpublish_page', { page_id: publishing }))).toBe('invalid_state')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(operator), 'delete_page', { page_id: publishing }))).toBe('ok')
  })
})
