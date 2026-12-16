// import_media queues without alt, records a snapshot of the job ids, and undo reverses each job.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { changes, jobs, media } from '../../server/db/schema'
import { OPERATION_BY_NAME, agentPrincipal, inputJsonSchema, invoke, toolDescription } from '../../server/services/agent/operations'
import { createMediaImportHandler } from '../../server/services/agent/media'
import { loadTools } from '../../server/services/agent/mcp'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { runJobsOnce } from '../../server/services/jobs'
import { AppError } from '../../server/services/errors'
import { importMedia } from '../../server/services/ops/media/import_media'
import { authorise } from '../../server/services/policy/authorise'
import { callOperation, code, drain, handlers, world, type World } from '../agent-helpers'

const REASON = 'The owner asked for this.'
const ALT = 'A brown dog on a blanket.'
const IMG = 'https://photos.example.org/dogs/rescued-dog.png'
const REFUSAL = "You don't have permission to do that."
const PUBLIC = async () => ['93.184.216.34']

type Shot = { media_id: string; alt: string | null; decorative: boolean; focal: { x: number; y: number } | null; use_in_props: { media: string; alt: string } }
type Imported = { import_id: string; status: string; site_content_notice?: string }
type Finished = { status: string; duplicate?: boolean; error?: string; media?: Shot }

const call = (w: World, name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as Finished & Imported & { imports?: { import_id: string }[]; changes?: { title: string; status: string }[]; result?: { page_id: string }; change?: { id: string }; sections?: { type: string; block_id: string }[] }

function png(red = 40) {
  return sharp({ create: { width: 40, height: 30, channels: 3, background: { r: red, g: 80, b: 20 } } }).png().toBuffer()
}

function fakeFetch(routes: Record<string, () => Promise<Response> | Response>, seen: string[] = []) {
  return (async (url: string) => {
    seen.push(url)
    const route = routes[url]
    return route ? route() : new Response('nope', { status: 404 })
  }) as unknown as typeof fetch
}

async function runImports(w: World, fetchImpl: typeof fetch) {
  const dir = mkdtempSync(join(tmpdir(), 'sb-import-media-'))
  const running = { ...handlers, agent_media_import: createMediaImportHandler(dir, { fetch: fetchImpl, resolve: PUBLIC }), media_renditions: { run: () => ({}) } }
  for (let i = 0; i < 10; i++) if ((await runJobsOnce(w.ctx, running)) === 0) return
}

function snapshots(w: World) {
  return w.ctx.db.select().from(changes).all().filter((item) => item.kind === 'snapshot' && item.title === 'import_media' && item.status === 'published')
}

function liveNamed(w: World, filename: string) {
  return w.ctx.db.select().from(media).where(eq(media.filename, filename)).all().filter((row) => !row.deletedAt)
}

async function failure(fn: () => unknown): Promise<AppError> {
  try {
    await fn()
    expect.unreachable()
  } catch (error) {
    expect(error).toBeInstanceOf(AppError)
    return error as AppError
  }
  throw new Error('unreachable')
}

describe('import_media', () => {
  it('queues a photo with no alt, stores it with no alt, and publishing a page that uses it is blocked', async () => {
    const w = await world([])
    const bytes = await png(12)
    const queued = call(w, 'import_media', { url: IMG, reason: REASON })
    expect(queued.status).toBe('queued')
    expect(queued.import_id).toBeTruthy()
    await runImports(w, fakeFetch({ [IMG]: () => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }) }))
    const done = call(w, 'get_media_import', { import_id: queued.import_id })
    expect(done.status).toBe('done')
    expect(done.duplicate).toBe(false)
    expect(done.media).toMatchObject({ filename: 'rescued-dog.png', alt: null, decorative: false, kind: 'image' })
    expect(done.media!.use_in_props).toEqual({ media: done.media!.media_id, alt: '' })
    const row = w.ctx.db.select().from(media).all().find((item) => item.id === done.media!.media_id)
    expect(row?.alt).toBeNull()
    expect(row?.decorative).toBe(false)

    const created = call(w, 'create_page', {
      title: 'Bare import',
      page_type: 'standard',
      slug: 'bare-import',
      sections: [{ type: 'Image', props: { image: done.media!.use_in_props } }],
      reason: REASON,
    })
    const refused = await failure(() => call(w, 'publish_page', { page_id: created.result!.page_id, reason: 'Publish the page that uses the photo.' }))
    expect(refused.code).toBe('validation_failed')
    expect(refused.fields?.map((field) => field.message).join(' ')).toMatch(/alt text/)
  })

  it('refuses a role without media.upload before it queues', async () => {
    const w = await world([])
    const raw = { url: IMG, reason: REASON }
    const refused = await failure(() => invoke(w.ctx, agentPrincipal({ ...w.agent, actor: { ...w.agent.actor, role: 'none', isOperator: false } }, 'mcp'), 'import_media', raw))
    expect(refused.code).toBe('forbidden')
    expect(refused.message).toBe(REFUSAL)
    expect(w.ctx.db.select().from(jobs).all().filter((job) => job.kind === 'agent_media_import')).toHaveLength(0)
    expect(snapshots(w)).toHaveLength(0)
    const looked = call(w, 'import_media', raw)
    expect(looked.status).toBe('queued')
  })

  it('undo after a finished new import bins the row', async () => {
    const w = await world([])
    const bytes = await png(30)
    const queued = call(w, 'import_media', { url: IMG, alt: ALT, reason: REASON })
    await runImports(w, fakeFetch({ [IMG]: () => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }) }))
    const done = call(w, 'get_media_import', { import_id: queued.import_id })
    expect(liveNamed(w, 'rescued-dog.png')).toHaveLength(1)
    const snap = snapshots(w).at(-1)!
    expect((snap.snapshot as { op?: string; before?: { jobIds?: string[] } }).op).toBe('import_media')
    expect((snap.snapshot as { before?: { jobIds?: string[] } }).before?.jobIds).toEqual([queued.import_id])
    await invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'undo_change', { change_id: snap.id, reason: 'Take the photo back.' })
    const row = w.ctx.db.select().from(media).all().find((item) => item.id === done.media!.media_id)
    expect(row?.deletedAt).toBeTruthy()
    expect(liveNamed(w, 'rescued-dog.png')).toHaveLength(0)
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, snap.id)).get()?.status).toBe('undone')
  })

  it('undo after a finished duplicate import restores the previous alt and focal', async () => {
    const w = await world([])
    const bytes = await png(55)
    const fetchImpl = fakeFetch({ [IMG]: () => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }) })
    const first = call(w, 'import_media', { url: IMG, alt: ALT, focal: { x: 25, y: 50 }, reason: REASON })
    await runImports(w, fetchImpl)
    const kept = call(w, 'import_media', { url: IMG, reason: 'Leave the description as it is.' })
    await runImports(w, fetchImpl)
    expect(call(w, 'get_media_import', { import_id: kept.import_id })).toMatchObject({ status: 'done', duplicate: true, media: { alt: ALT, focal: { x: 25, y: 50 } } })

    const second = call(w, 'import_media', { url: IMG, alt: 'A different description of the same dog.', focal: { x: 80, y: 20 }, reason: 'Replace the description.' })
    await runImports(w, fetchImpl)
    const replaced = call(w, 'get_media_import', { import_id: second.import_id })
    expect(replaced).toMatchObject({ status: 'done', duplicate: true, media: { alt: 'A different description of the same dog.', focal: { x: 80, y: 20 } } })
    const job = w.ctx.db.select().from(jobs).where(eq(jobs.id, second.import_id)).get()
    expect(job?.result).toMatchObject({ duplicate: true, prior: { alt: ALT, decorative: false } })

    const snap = snapshots(w).at(-1)!
    const input = importMedia.input.parse({ url: IMG, alt: 'A different description of the same dog.', focal: { x: 80, y: 20 }, reason: 'Replace the description.' })
    const principal = agentPrincipal(w.agent, 'rest')
    authorise(principal, importMedia, input)
    await importMedia.undo(w.ctx, principal, input)
    expect(call(w, 'get_media_import', { import_id: first.import_id }).media).toMatchObject({ alt: ALT, decorative: false, focal: { x: 25, y: 50 } })
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, snap.id)).get()?.status).toBe('undone')
    expect(liveNamed(w, 'rescued-dog.png')).toHaveLength(1)
  })

  it('undo before the job runs means the photo never appears', async () => {
    const w = await world([])
    const seen: string[] = []
    const bytes = await png()
    const queued = call(w, 'import_media', { url: IMG, reason: REASON })
    const snap = snapshots(w).at(-1)!
    await invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'undo_change', { change_id: snap.id, reason: 'Do not fetch it.' })
    await runImports(w, fakeFetch({ [IMG]: () => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }) }, seen))
    expect(seen).toHaveLength(0)
    expect(call(w, 'get_media_import', { import_id: queued.import_id })).toMatchObject({ status: 'cancelled' })
    expect(liveNamed(w, 'rescued-dog.png')).toHaveLength(0)
    expect(w.ctx.db.select().from(jobs).where(eq(jobs.id, queued.import_id)).get()?.state).toBe('failed')
  })

  it('undo while the fetch is in progress cancels the write, and a write that already landed is binned', async () => {
    const w = await world([])
    const bytes = await png(70)
    let release!: () => void
    let started!: () => void
    const entered = new Promise<void>((resolve) => {
      started = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fetching = (async () => {
      started()
      await gate
      return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } })
    }) as unknown as typeof fetch
    const queued = call(w, 'import_media', { url: IMG, alt: ALT, reason: REASON })
    const running = runImports(w, fetching)
    await entered
    expect(w.ctx.db.select().from(jobs).where(eq(jobs.id, queued.import_id)).get()?.state).toBe('running')
    const snap = snapshots(w).at(-1)!
    await invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'undo_change', { change_id: snap.id, reason: 'Stop the fetch.' })
    release()
    await running
    expect(call(w, 'get_media_import', { import_id: queued.import_id }).status).toBe('cancelled')
    expect(liveNamed(w, 'rescued-dog.png')).toHaveLength(0)

    const again = call(w, 'import_media', { url: IMG, alt: ALT, reason: 'Import it after all.' })
    await runImports(w, fakeFetch({ [IMG]: () => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }) }))
    const done = call(w, 'get_media_import', { import_id: again.import_id })
    expect(done.status).toBe('done')
    w.ctx.db.update(jobs).set({ state: 'running' }).where(eq(jobs.id, again.import_id)).run()
    const written = snapshots(w).at(-1)!
    await invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'undo_change', { change_id: written.id, reason: 'The job had already saved the photo.' })
    expect(w.ctx.db.select().from(media).all().find((item) => item.id === done.media!.media_id)?.deletedAt).toBeTruthy()
  })

  it('refuses to bin an import that is already on a live page', async () => {
    const w = await world([])
    const bytes = await png(90)
    const queued = call(w, 'import_media', { url: IMG, alt: ALT, reason: REASON })
    await runImports(w, fakeFetch({ [IMG]: () => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }) }))
    const done = call(w, 'get_media_import', { import_id: queued.import_id })
    const created = call(w, 'create_page', {
      title: 'Live import',
      page_type: 'standard',
      slug: 'live-import',
      sections: [{ type: 'Image', props: { image: done.media!.use_in_props } }],
      reason: REASON,
    })
    const published = call(w, 'publish_page', { page_id: created.result!.page_id, reason: 'The photo has alt text.' })
    expect(published).toMatchObject({ jobId: expect.any(String) })
    await drain(w)
    const snap = snapshots(w).at(-1)!
    const refused = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'undo_change', { change_id: snap.id, reason: 'Try to bin a live photo.' }))
    expect(refused.code).toBe('conflict')
    expect(refused.message).toBe(`Cannot undo this import: ${done.media!.media_id} is on a live page.`)
    expect(liveNamed(w, 'rescued-dog.png')).toHaveLength(1)
  })

  it('a failed import has nothing to undo', async () => {
    const w = await world([])
    const queued = call(w, 'import_media', { url: 'https://photos.example.org/gone.png', alt: ALT, reason: REASON })
    await runImports(w, fakeFetch({}))
    expect(call(w, 'get_media_import', { import_id: queued.import_id }).status).toBe('failed')
    const before = w.ctx.db.select().from(media).all().length
    const snap = snapshots(w).at(-1)!
    await invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'undo_change', { change_id: snap.id, reason: 'Nothing was stored.' })
    expect(w.ctx.db.select().from(media).all()).toHaveLength(before)
    expect(call(w, 'get_media_import', { import_id: queued.import_id }).status).toBe('failed')
  })

  it('advertises the operation schema on MCP and REST', async () => {
    const listed = OPERATION_BY_NAME.get('import_media')!
    expect(listed.input).toBe(importMedia.input)
    expect(listed.undo?.kind).toBe('snapshot')
    const schema = inputJsonSchema(listed) as { properties?: Record<string, { description?: string }>; required?: string[] }
    expect(schema.required).toEqual(['reason'])
    expect(schema.properties?.alt?.description).not.toMatch(/Required unless/)
    expect(schema.properties?.items?.description).not.toMatch(/alt or decorative/)
    expect(toolDescription(listed)).not.toMatch(/alt text is missing/)
    expect(toolDescription(listed)).not.toMatch(/Alt text describing what is visible/)
    expect(loadTools({ names: ['import_media'] }).tools[0]?.inputSchema).toEqual(schema)
    const w = await world([])
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'import_media' }) as { inputSchema: unknown; undo?: { kind: string } }
    expect(described.inputSchema).toEqual(schema)
    expect(described.undo).toEqual({ kind: 'snapshot' })
    const spec = buildOpenApi() as { paths: Record<string, { post?: { description?: string; requestBody?: { content: Record<string, { schema: { required?: string[] } }> } } }> }
    const post = spec.paths['/media/imports']?.post
    expect(post?.description).not.toMatch(/alt text is missing/)
    expect(post?.description).not.toMatch(/Alt text describing what is visible/)
    expect(post?.requestBody?.content['application/json']?.schema.required).toEqual(['reason'])
    expect(await code(() => call(w, 'import_media', { url: 'http://photos.example.org/a.png', reason: REASON }))).toBe('validation_failed')
  })
})
