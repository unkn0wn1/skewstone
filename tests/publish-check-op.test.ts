import { describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { applyPageOps, createPage } from '../server/services/pages'
import { createPublishHandler } from '../server/services/publish'
import { runJobsOnce } from '../server/services/jobs'
import { addSitePart, editSitePart, requireSitePart } from '../server/services/site-parts'
import { createUser } from '../server/services/auth'
import { INSTALL_MIGRATIONS } from '../server/db/install-migrations'
import { runMigrations } from '../server/db/migrate'
import { canCallOperation } from '../server/services/agent/discovery'
import { OPERATION_BY_NAME } from '../server/services/agent/operations'
import { addToken, callOperation, drain, world } from './agent-helpers'
import { EMB, IMG } from './helpers'

const REASON = 'The owner asked to put this live.'
const handlers = { publish: createPublishHandler(), send_email: { run: () => ({ skipped: true }) }, purge_cache: { run: () => ({ skipped: true }) } }

type PublishReply = { status: string; jobId: string; check: string; message: string }

function readyPage(w: Awaited<ReturnType<typeof world>>, actor: typeof w.publisher, title: string) {
  const { page } = createPage(w.ctx, actor, { title, template: 'campaign' })
  const r = applyPageOps(w.ctx, actor, page.id, 0, [{ op: 'add_block', block: { type: 'Hero', props: { heading: title, image: IMG } } }])
  applyPageOps(w.ctx, actor, page.id, r.revision, [
    { op: 'add_block', block: { type: 'DonationEmbed', props: { embed: EMB } } },
    { op: 'update_props', blockId: r.doc.blocks[0]!.id, props: { image: IMG } },
  ])
  return page
}

async function followCheck(w: Awaited<ReturnType<typeof world>>, agent: ReturnType<typeof addToken>['agent'], reply: PublishReply) {
  expect(['queued', 'publishing', 'live']).toContain(reply.status)
  expect(reply.jobId).toMatch(/^job_/)
  expect(reply.check).toBe('get_job')
  const op = OPERATION_BY_NAME.get(reply.check)!
  expect(canCallOperation(agent, op)).toBe(true)
  const listed = callOperation(w.ctx, agent, 'list_ops', { group: 'content' }) as { ops: { name: string }[] }
  expect(listed.ops.some((row) => row.name === 'get_job')).toBe(true)
  const job = callOperation(w.ctx, agent, reply.check, { job_id: reply.jobId }) as { id: string; state: string }
  expect(job.id).toBe(reply.jobId)
  expect(['queued', 'running', 'done']).toContain(job.state)
}

describe('publish replies name a check the caller can use', () => {
  it('lets a publisher follow publish_page and publish_site_part with get_job', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const page = readyPage(w, w.publisher, 'Pat page')
    const pageReply = callOperation(w.ctx, publisher.agent, 'publish_page', { page_id: page.id, reason: REASON }) as PublishReply
    await followCheck(w, publisher.agent, pageReply)

    const banner = addSitePart(w.ctx, w.admin, { kind: 'banner', label: 'Pat strip' }).id
    const part = requireSitePart(w.ctx, banner)
    editSitePart(w.ctx, w.publisher, banner, part.draftRevision, { schemaVersion: 1, enabled: true, message: 'Hello from Pat', link: null, tone: 'info' })
    const partReply = callOperation(w.ctx, publisher.agent, 'publish_site_part', { site_part_id: banner, reason: REASON }) as PublishReply
    await followCheck(w, publisher.agent, partReply)
    await drain(w)
    const done = callOperation(w.ctx, publisher.agent, 'get_job', { job_id: pageReply.jobId }) as { state: string }
    expect(done.state).toBe('done')
  })

  it('lets a designer follow publish_brand and publish_page_type with get_job', async () => {
    const w = await world()
    const designer = addToken(w, { name: 'Asha AI', access: 'draft', ownerUserId: w.editor.id })
    callOperation(w.ctx, designer.agent, 'edit_brand', { set: { customCss: '.check-op { color: navy; }' }, reason: REASON })
    const brand = callOperation(w.ctx, designer.agent, 'publish_brand', { reason: REASON }) as PublishReply
    await followCheck(w, designer.agent, brand)

    const defined = callOperation(w.ctx, designer.agent, 'define_page_type', {
      key: 'check-op',
      rules: { label: 'Check op', allowed_blocks: ['RichText', 'Hero'], required_blocks: [], starting_blocks: [] },
      reason: REASON,
    }) as { id: string }
    const typeReply = callOperation(w.ctx, designer.agent, 'publish_page_type', { id: defined.id, reason: REASON }) as PublishReply
    await followCheck(w, designer.agent, typeReply)
  })

  it('lets a publisher read a lead job that absorbed theirs, and hides someone else\'s job', async () => {
    const w = await world()
    const { user } = createUser(w.ctx, { email: 'kim@example.org', name: 'Kim', role: 'publisher', password: 'a-long-test-password' })
    const kim = { id: user.id, role: user.role, isOperator: false }
    const pat = addToken(w, { name: 'Pat AI', access: 'draft', ownerUserId: w.publisher.id })
    const kimTok = addToken(w, { name: 'Kim AI', access: 'draft', ownerUserId: kim.id })
    const pageA = readyPage(w, w.publisher, 'Alpha')
    const pageB = readyPage(w, kim, 'Beta')
    const first = callOperation(w.ctx, pat.agent, 'publish_page', { page_id: pageA.id, reason: REASON }) as PublishReply
    const second = callOperation(w.ctx, kimTok.agent, 'publish_page', { page_id: pageB.id, reason: REASON }) as PublishReply
    expect(second.jobId).not.toBe(first.jobId)
    await runJobsOnce(w.ctx, handlers)
    const { jobs } = await import('../server/db/schema')
    const rows = w.ctx.db.select().from(jobs).all().filter((j) => j.id === first.jobId || j.id === second.jobId)
    const absorbed = rows.find((j) => typeof j.payload.mergedInto === 'string')
    const leadId = typeof absorbed?.payload.mergedInto === 'string' ? absorbed.payload.mergedInto : ''
    expect(leadId).toBeTruthy()
    expect([first.jobId, second.jobId]).toContain(leadId)
    const absorbedId = absorbed!.id
    const absorbedTok = absorbedId === second.jobId ? kimTok : pat
    const leadTok = leadId === first.jobId ? pat : kimTok
    const own = callOperation(w.ctx, absorbedTok.agent, 'get_job', { job_id: absorbedId }) as { id: string }
    expect(own.id).toBe(absorbedId)
    const lead = callOperation(w.ctx, absorbedTok.agent, 'get_job', { job_id: leadId }) as { id: string }
    expect(lead.id).toBe(leadId)
    expect(() => callOperation(w.ctx, leadTok.agent, 'get_job', { job_id: absorbedId })).toThrow(/That job/)
  })
})

describe('install migration 0013', () => {
  it('raises a stored old default of 10 to 30, and leaves other values and demo tokens alone', () => {
    const prior = INSTALL_MIGRATIONS.filter((m) => m.name !== '0013_publish_alert_default.sql')
    const db = new Database(':memory:')
    runMigrations(db, prior)
    db.prepare(`INSERT INTO identities (id, email, name, status, platform_operator, created_at) VALUES ('idn_old', 'old@example.org', 'Old', 'active', 0, '2026-01-01T00:00:00.000Z')`).run()
    const insert = db.prepare(`INSERT INTO agent_tokens (
      id, identity_id, name, secret_hash, prefix, access, rules, limits, status, expires_at, created_at, created_by, created_site_id
    ) VALUES (?, 'idn_old', ?, ?, ?, 'draft', '[]', ?, 'active', '2027-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'idn_old', 'site_test')`)
    insert.run('agt_old', 'Old default', 'hash-old', 'sbt_old1', JSON.stringify({ readPerMinute: 120, writePerMinute: 30, publishPerHour: 10, publishPerDay: 30 }))
    insert.run('agt_custom', 'Custom', 'hash-custom', 'sbt_cus1', JSON.stringify({ publishPerHour: 12 }))
    insert.run('agt_null', 'Unset', 'hash-null', 'sbt_nul1', null)
    insert.run('agt_demo', 'Demo', 'hash-demo', 'sbt_dabc', JSON.stringify({ readPerMinute: 60, writePerMinute: 20, publishPerHour: 10, publishPerDay: 20 }))
    insert.run('agt_dchance', 'Looks like demo', 'hash-dch', 'sbt_dXYZ', JSON.stringify({ readPerMinute: 120, writePerMinute: 30, publishPerHour: 10, publishPerDay: 30 }))
    expect(runMigrations(db, INSTALL_MIGRATIONS)).toEqual(['0013_publish_alert_default.sql'])
    const limits = (id: string) => JSON.parse((db.prepare('SELECT limits FROM agent_tokens WHERE id = ?').get(id) as { limits: string | null }).limits ?? 'null') as { publishPerHour?: number } | null
    expect(limits('agt_old')?.publishPerHour).toBe(30)
    expect(limits('agt_custom')?.publishPerHour).toBe(12)
    expect(limits('agt_null')).toBeNull()
    expect(limits('agt_demo')?.publishPerHour).toBe(10)
    expect(limits('agt_dchance')?.publishPerHour).toBe(30)
    expect(runMigrations(db, INSTALL_MIGRATIONS)).toEqual([])
    db.close()
  })
})
