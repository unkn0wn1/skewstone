// publish_page and publish_site_part are snapshot undos (ADR 0029).
// A session and a token get the same row. An owned open content change stays the only undo.
import { desc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { changes } from '../server/db/schema'
import type { ChangeRow } from '../server/services/agent/changes'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { applyPageOps, createPage, readDoc, requirePage } from '../server/services/pages'
import { currentRelease } from '../server/services/publish'
import { renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { addSitePart, editSitePart, readSitePartDoc, requireSitePart } from '../server/services/site-parts'
import type { BannerDoc } from '../shared/site-parts'
import { callOperation, code, drain, world, type World } from './agent-helpers'

const REASON = 'The owner asked to publish this.'
const FIRST = 'Join us tonight.'
const SECOND = 'SECOND LIVE SENTENCE'

function site(): SiteRenderContext {
  return {
    name: 'Test charity',
    origin: 'https://example.org',
    titlePattern: '{page} | {site}',
    allowIndexing: true,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: null,
    footer: null,
    banner: null,
    menus: {},
    pagesById: {},
    media: {},
    embeds: {},
  }
}

async function liveHtml(ctx: World['ctx'], pageId: string): Promise<string | null> {
  const page = requirePage(ctx, pageId)
  if (!page.publishedVersionId || !page.publishedPath) return null
  const rendered = await renderPageHtml({
    doc: readDoc(ctx, page.publishedVersionId),
    pageId,
    versionId: page.publishedVersionId,
    path: page.publishedPath,
    site: site(),
  })
  return rendered.html
}

function setText(w: World, pageId: string, text: string) {
  const page = requirePage(w.ctx, pageId)
  const doc = readDoc(w.ctx, page.draftVersionId!)
  const block = doc.blocks.find((b) => b.type === 'RichText')
  if (!block) throw new Error('no rich text')
  applyPageOps(w.ctx, w.admin, pageId, page.draftRevision, [
    {
      op: 'update_props',
      blockId: block.id,
      props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } },
    },
  ])
}

function draftPage(w: World, title: string, slug: string, text: string): string {
  const { page } = createPage(w.ctx, w.admin, { title, template: 'standard', slug })
  applyPageOps(w.ctx, w.admin, page.id, 0, [
    { op: 'set_seo', description: title },
    {
      op: 'add_block',
      block: { type: 'RichText', props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } } },
    },
  ])
  return page.id
}

type Snap = { op: string; before: { id: string; beforePublishedVersionId: string | null; afterVersionId?: string | null } }

function publishes(ctx: World['ctx'], op: string, id: string): ChangeRow[] {
  return ctx.db
    .select()
    .from(changes)
    .where(eq(changes.siteId, ctx.siteId))
    .orderBy(desc(changes.createdAt))
    .all()
    .filter((row) => {
      if (row.kind !== 'snapshot' || row.undoOf) return false
      const env = row.snapshot as Snap | null
      return env?.op === op && env.before?.id === id
    })
}

function shape(row: ChangeRow) {
  const before = (row.snapshot as Snap).before
  return {
    kind: row.kind,
    status: row.status,
    op: (row.snapshot as Snap).op,
    wasLive: before.beforePublishedVersionId != null,
    sealedNext: typeof before.afterVersionId === 'string',
  }
}

function setBanner(w: World, id: string, message: string) {
  const part = requireSitePart(w.ctx, id)
  editSitePart(w.ctx, w.admin, id, part.draftRevision, { schemaVersion: 1, enabled: true, message, link: null, tone: 'info' })
}

function liveMessage(ctx: World['ctx'], id: string): string | null {
  const part = requireSitePart(ctx, id)
  if (!part.publishedVersionId) return null
  return (readSitePartDoc(ctx, part, part.publishedVersionId) as BannerDoc).message
}

describe('publish_page and publish_site_part snapshot undo', () => {
  it('a session publish followed by undo restores the previous live HTML', async () => {
    const w = await world()
    const before = await liveHtml(w.ctx, w.pageId)
    expect(before).toContain('Join us')

    w.clock.advance(1000)
    setText(w, w.pageId, SECOND)
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_page', { page_id: w.pageId, overrideReason: 'Publish the edited events page.' })
    await drain(w)
    expect(await liveHtml(w.ctx, w.pageId)).toContain(SECOND)

    const row = publishes(w.ctx, 'publish_page', w.pageId)[0]!
    expect(row.tokenId).toBeNull()
    expect(shape(row)).toEqual({ kind: 'snapshot', status: 'published', op: 'publish_page', wasLive: true, sealedNext: true })

    await invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: row.id, reason: 'Undo the publish.' })
    await drain(w)
    const restored = await liveHtml(w.ctx, w.pageId)
    expect(restored).toContain('Join us')
    expect(restored).not.toContain(SECOND)
    expect(requirePage(w.ctx, w.pageId).publishedVersionId).toBe((row.snapshot as Snap).before.beforePublishedVersionId)
  })

  it('a first publish followed by undo takes the page offline, and a token matches the session', async () => {
    const w = await world()
    const sessionId = draftPage(w, 'Session first', 'session-first', FIRST)
    const tokenId = draftPage(w, 'Token first', 'token-first', FIRST)

    w.clock.advance(1000)
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_page', { page_id: sessionId, overrideReason: 'Publish the session page.' })
    w.clock.advance(1000)
    callOperation(w.ctx, w.agent, 'publish_page', { page_id: tokenId, override_reason: 'Publish the token page.', reason: REASON })
    await drain(w)

    const sessionRow = publishes(w.ctx, 'publish_page', sessionId)[0]!
    const tokenRow = publishes(w.ctx, 'publish_page', tokenId)[0]!
    expect(shape(sessionRow)).toEqual(shape(tokenRow))
    expect(shape(sessionRow).wasLive).toBe(false)
    expect(sessionRow.tokenId).toBeNull()
    expect(tokenRow.tokenId).toBe(w.tokenId)
    expect(await liveHtml(w.ctx, sessionId)).toContain(FIRST)
    expect(await liveHtml(w.ctx, tokenId)).toContain(FIRST)

    await invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: sessionRow.id, reason: 'Undo the first publish.' })
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: tokenRow.id, reason: 'Undo the first publish.' })
    await drain(w)

    for (const id of [sessionId, tokenId]) {
      const page = requirePage(w.ctx, id)
      expect(page.publishedVersionId).toBeNull()
      expect(page.workflowState).toBe('unpublished')
      expect(page.deletedAt).toBeNull()
      expect(currentRelease(w.ctx)?.manifest.pages[id]).toBeUndefined()
      expect(await liveHtml(w.ctx, id)).toBeNull()
    }
  })

  it('refuses to undo a page publish that a later publish overwrote', async () => {
    const w = await world()
    w.clock.advance(1000)
    setText(w, w.pageId, SECOND)
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_page', { page_id: w.pageId, overrideReason: 'Publish the second version.' })
    await drain(w)
    const first = publishes(w.ctx, 'publish_page', w.pageId)[0]!

    w.clock.advance(1000)
    setText(w, w.pageId, 'THIRD LIVE SENTENCE')
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_page', { page_id: w.pageId, overrideReason: 'Publish the third version.' })
    await drain(w)

    expect(await code(() => invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: first.id, reason: 'Undo the earlier publish.' }))).toBe('conflict')
    expect(await liveHtml(w.ctx, w.pageId)).toContain('THIRD LIVE SENTENCE')
  })

  it('an open content change is the only undo row for that publish', async () => {
    const w = await world()
    const created = (await invoke(w.ctx, guiPrincipal(w.admin), 'create_page', { title: 'From the builder', template: 'standard', slug: 'from-the-builder' })) as {
      page: { id: string }
      changeId: string
    }
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_page', { page_id: created.page.id, overrideReason: 'Publish the created page.' })
    await drain(w)
    expect(publishes(w.ctx, 'publish_page', created.page.id)).toEqual([])
    const row = w.ctx.db.select().from(changes).where(eq(changes.id, created.changeId)).get()!
    expect(row.kind).toBe('content')
    expect(row.tokenId).toBeNull()
  })

  it('publishes a site part the same way: restore, first publish offline, session matches token', async () => {
    const w = await world()
    const session = addSitePart(w.ctx, w.admin, { kind: 'banner', label: 'Session strip' }).id
    w.clock.advance(1000)
    setBanner(w, session, 'First strip')
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_site_part', { site_part_id: session })
    await drain(w)
    expect(liveMessage(w.ctx, session)).toBe('First strip')

    w.clock.advance(1000)
    setBanner(w, session, 'Second strip')
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_site_part', { site_part_id: session })
    await drain(w)
    expect(liveMessage(w.ctx, session)).toBe('Second strip')
    const edited = publishes(w.ctx, 'publish_site_part', session).find((row) => shape(row).wasLive)!
    expect(shape(edited)).toEqual({ kind: 'snapshot', status: 'published', op: 'publish_site_part', wasLive: true, sealedNext: true })
    await invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: edited.id, reason: 'Undo the banner publish.' })
    await drain(w)
    expect(liveMessage(w.ctx, session)).toBe('First strip')

    const sessionFirst = addSitePart(w.ctx, w.admin, { kind: 'banner', label: 'Session offline' }).id
    const tokenFirst = addSitePart(w.ctx, w.admin, { kind: 'banner', label: 'Token offline' }).id
    w.clock.advance(1000)
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_site_part', { site_part_id: sessionFirst })
    w.clock.advance(1000)
    callOperation(w.ctx, w.agent, 'publish_site_part', { site_part_id: tokenFirst, reason: REASON })
    await drain(w)
    const sessionRow = publishes(w.ctx, 'publish_site_part', sessionFirst)[0]!
    const tokenRow = publishes(w.ctx, 'publish_site_part', tokenFirst)[0]!
    expect(shape(sessionRow)).toEqual(shape(tokenRow))
    expect(shape(sessionRow).wasLive).toBe(false)
    expect(sessionRow.tokenId).toBeNull()
    expect(tokenRow.tokenId).toBe(w.tokenId)

    await invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: sessionRow.id, reason: 'Take the session banner offline.' })
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: tokenRow.id, reason: 'Take the token banner offline.' })
    await drain(w)
    for (const id of [sessionFirst, tokenFirst]) {
      expect(requireSitePart(w.ctx, id).publishedVersionId).toBeNull()
      expect(requireSitePart(w.ctx, id).workflowState).toBe('unpublished')
      expect(currentRelease(w.ctx)?.manifest.siteParts[id]).toBeUndefined()
    }

    w.clock.advance(1000)
    setBanner(w, session, 'Second strip again')
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_site_part', { site_part_id: session })
    await drain(w)
    const earlier = publishes(w.ctx, 'publish_site_part', session).find((row) => row.status === 'published' && shape(row).wasLive)!
    w.clock.advance(1000)
    setBanner(w, session, 'Third strip')
    await invoke(w.ctx, guiPrincipal(w.admin), 'publish_site_part', { site_part_id: session })
    await drain(w)
    expect(await code(() => invoke(w.ctx, guiPrincipal(w.admin), 'undo_change', { change_id: earlier.id, reason: 'Undo the earlier banner.' }))).toBe('conflict')
    expect(liveMessage(w.ctx, session)).toBe('Third strip')
  })
})
