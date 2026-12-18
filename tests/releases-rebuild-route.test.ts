// The builder's rebuild button posts here. The handler only signs the person in and calls rebuild_site.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createEvent } from 'h3'
import { describe, expect, it } from 'vitest'
import { jobs } from '../server/db/schema'
import rebuildRoute from '../server/api/v1/releases/rebuild.post'
import type { ActingAs, ServiceCtx } from '../server/services/context'
import { world } from './agent-helpers'
import { setup } from './helpers'

const REASON = 'A server release changed how pages render.'

function post(ctx: ServiceCtx, actor: ActingAs | undefined, body: unknown) {
  const req = {
    method: 'POST',
    url: '/api/v1/releases/rebuild',
    headers: { 'content-type': 'application/json' },
    body,
  } as unknown as IncomingMessage
  const res = { statusCode: 200 } as ServerResponse
  const event = createEvent(req, res)
  if (actor) event.context.actor = actor
  event.context.site = { ctx: () => ctx }
  return { event, res }
}

function requestJobs(ctx: ServiceCtx) {
  return ctx.db
    .select()
    .from(jobs)
    .all()
    .filter((job) => (job.payload as { rebuild?: string }).rebuild === 'request')
}

describe('POST /api/v1/releases/rebuild', () => {
  it('calls rebuild_site and queues a re-render of the live pages', async () => {
    const w = await world()
    const { event, res } = post(w.ctx, w.admin, { reason: REASON })
    const body = await rebuildRoute(event)
    expect(res.statusCode).toBe(200)
    expect(body).toEqual({ rebuilding: true })
    const waiting = requestJobs(w.ctx).filter((job) => job.state === 'queued')
    expect(waiting).toHaveLength(1)
    expect(waiting[0]!.payload).toEqual({ rebuild: 'request' })
    expect(waiting[0]!.createdBy).toBe(w.admin.id)
  })

  it('refuses a publisher', async () => {
    const w = await world()
    const { event, res } = post(w.ctx, w.publisher, { reason: REASON })
    const body = await rebuildRoute(event)
    expect(res.statusCode).toBe(403)
    expect(body).toMatchObject({ error: { code: 'forbidden' } })
    expect(requestJobs(w.ctx)).toEqual([])
  })

  it('refuses a site that has never been published', async () => {
    const s = setup()
    const { event, res } = post(s.ctx, s.admin, { reason: REASON })
    const body = await rebuildRoute(event)
    expect(res.statusCode).toBe(409)
    expect(body).toMatchObject({
      error: { code: 'invalid_state', message: 'This site has never been published, so there is nothing to re-render.' },
    })
    expect(requestJobs(s.ctx)).toEqual([])
  })

  it('passes a short reason through to rebuild_site', async () => {
    const w = await world()
    const { event, res } = post(w.ctx, w.admin, { reason: 'no' })
    const body = await rebuildRoute(event)
    expect(res.statusCode).toBe(400)
    expect(body).toMatchObject({ error: { code: 'validation_failed' } })
    expect(requestJobs(w.ctx)).toEqual([])
  })

  it('asks the person to sign in', async () => {
    const w = await world()
    const { event, res } = post(w.ctx, undefined, { reason: REASON })
    const body = await rebuildRoute(event)
    expect(res.statusCode).toBe(401)
    expect(body).toMatchObject({ error: { code: 'unauthenticated' } })
  })
})
