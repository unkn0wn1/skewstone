// Snapshot capture/restore for settings and brand ops (ADR 0029).
import { and, eq, sql } from 'drizzle-orm'
import { newId } from '../../../shared/ids'
import { readSettings } from '../../../shared/settings'
import { agentSoulProposals, brandPacks, jobs, secrets, sites } from '../../db/schema'
import { audit } from '../audit'
import { editBrand, getOrCreateBrand, readBrandDoc } from '../brand'
import { currentRelease } from '../publish'
import { publishBrand } from '../publish-now'
import { applySoul } from '../soul'
import { enqueueJob } from '../jobs'
import { backupSettingsSnapshot, updateBackupSettings } from '../site-admin'
import { iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError } from '../errors'
import { setWebhook } from './webhook'
import type { OperationUndo } from './undo'

function siteRow(ctx: ServiceCtx) {
  return ctx.db.select().from(sites).where(eq(sites.id, ctx.siteId)).get()!
}

function secretCipher(ctx: ServiceCtx, name: string): string | null {
  return ctx.db.select({ ciphertext: secrets.ciphertext }).from(secrets).where(and(eq(secrets.siteId, ctx.siteId), eq(secrets.name, name))).get()?.ciphertext ?? null
}

function writeSecretCipher(ctx: ServiceCtx, name: string, ciphertext: string | null, actor: ActingAs) {
  const existing = ctx.db.select().from(secrets).where(and(eq(secrets.siteId, ctx.siteId), eq(secrets.name, name))).get()
  if (ciphertext == null) {
    if (existing) ctx.db.delete(secrets).where(eq(secrets.id, existing.id)).run()
    return
  }
  const now = iso(ctx)
  if (existing) ctx.db.update(secrets).set({ ciphertext, updatedBy: actor.id, updatedAt: now }).where(eq(secrets.id, existing.id)).run()
  else ctx.db.insert(secrets).values({ id: newId('secret', ctx.now().getTime()), siteId: ctx.siteId, name, ciphertext, updatedBy: actor.id, updatedAt: now }).run()
}

function queueSettingsRebuild(ctx: ServiceCtx, actor: ActingAs) {
  if (!currentRelease(ctx)) return
  const queued = ctx.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.siteId, ctx.siteId), eq(jobs.kind, 'publish'), eq(jobs.state, 'queued'), sql`json_extract(${jobs.payload}, '$.rebuild') = ${'settings'}`))
    .get()
  if (queued) return
  enqueueJob(ctx, 'publish', { rebuild: 'settings' }, { createdBy: actor.id })
}

export const updateSettingsUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => {
    const site = siteRow(ctx)
    return { name: site.name, primaryDomain: site.primaryDomain, settings: structuredClone(site.settings) }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { name: string; primaryDomain: string | null; settings: unknown }
    ctx.db.update(sites).set({ name: s.name, primaryDomain: s.primaryDomain, settings: s.settings as typeof sites.$inferSelect.settings }).where(eq(sites.id, ctx.siteId)).run()
    queueSettingsRebuild(ctx, actor)
    audit(ctx, actor, 'settings.updated', { type: 'site', id: ctx.siteId }, { changed: ['undo'], via: 'undo' })
  },
}

export const updateSoulUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => ({ soul: readSettings(siteRow(ctx).settings).soul }),
  restore: (ctx, snap, actor) => {
    const soul = (snap as { soul: string | null }).soul
    if (soul === null) {
      const site = siteRow(ctx)
      ctx.db.update(sites).set({ settings: { ...readSettings(site.settings), soul: null } }).where(eq(sites.id, ctx.siteId)).run()
      audit(ctx, actor, 'settings.soul.updated', { type: 'site', id: ctx.siteId }, { isDefault: true, via: 'undo' })
      return
    }
    applySoul(ctx, actor, soul)
  },
}

export const setAgentAlertsUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => {
    const w = readSettings(siteRow(ctx).settings).agent.webhook
    return { url: w.url, events: [...w.events], ciphertext: secretCipher(ctx, 'agent_webhook') }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { url: string | null; events: Array<'published' | 'blocked' | 'token_paused' | 'review_requested'>; ciphertext: string | null }
    writeSecretCipher(ctx, 'agent_webhook', s.ciphertext, actor)
    // setWebhook deletes the secret when url is null — put ciphertext back after if needed.
    setWebhook(ctx, actor, { url: s.url, events: s.events.filter((e) => e !== 'review_requested') as Array<'published' | 'blocked' | 'token_paused'> })
    if (s.ciphertext && s.url) writeSecretCipher(ctx, 'agent_webhook', s.ciphertext, actor)
  },
}

export const disconnectGoogleMailUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => ({
    ciphertext: secretCipher(ctx, 'gmail_oauth'),
    googleAccount: readSettings(siteRow(ctx).settings).mail.googleAccount,
  }),
  restore: (ctx, snap, actor) => {
    const s = snap as { ciphertext: string | null; googleAccount: string | null }
    writeSecretCipher(ctx, 'gmail_oauth', s.ciphertext, actor)
    const site = siteRow(ctx)
    const settings = readSettings(site.settings)
    ctx.db.update(sites).set({ settings: { ...settings, mail: { ...settings.mail, googleAccount: s.googleAccount } } }).where(eq(sites.id, ctx.siteId)).run()
    audit(ctx, actor, 'mail.google_connected', { type: 'site', id: ctx.siteId }, { via: 'undo', email: s.googleAccount })
  },
}

export const disconnectXaiLoginUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => ({ ciphertext: secretCipher(ctx, 'xai_oauth') }),
  restore: (ctx, snap, actor) => {
    writeSecretCipher(ctx, 'xai_oauth', (snap as { ciphertext: string | null }).ciphertext, actor)
    audit(ctx, actor, 'ai.xai_connected', { type: 'site', id: ctx.siteId }, { via: 'undo' })
  },
}

export const publishBrandUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => {
    const pack = getOrCreateBrand(ctx)
    return { beforePublishedVersionId: pack.publishedVersionId }
  },
  after: (ctx, _input, _result, before) => {
    // publishBrand seals the draft then queues a job; publishedVersionId updates when the job runs.
    const pack = getOrCreateBrand(ctx)
    return { ...(before as object), afterVersionId: pack.draftVersionId }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { beforePublishedVersionId: string | null; afterVersionId?: string | null }
    const pack = getOrCreateBrand(ctx)
    if (s.afterVersionId && pack.publishedVersionId && pack.publishedVersionId !== s.afterVersionId) {
      throw new AppError('conflict', 'Cannot undo this brand publish: the brand was published again since.', undefined, { conflicts: ['brand'] })
    }
    if (!s.beforePublishedVersionId) {
      ctx.db.update(brandPacks).set({ publishedVersionId: null, updatedAt: iso(ctx) }).where(eq(brandPacks.id, pack.id)).run()
      enqueueJob(ctx, 'purge_cache', { tags: ['shell'] }, { createdBy: actor.id })
      return
    }
    const doc = readBrandDoc(ctx, pack, s.beforePublishedVersionId)
    editBrand(ctx, actor, pack.draftRevision, doc)
    const fresh = getOrCreateBrand(ctx)
    if (fresh.draftVersionId === fresh.publishedVersionId) {
      ctx.db.update(brandPacks).set({ publishedVersionId: null }).where(eq(brandPacks.id, fresh.id)).run()
    }
    publishBrand(ctx, actor, { note: `Undo brand publish (restore ${s.beforePublishedVersionId}).` })
  },
}

function proposalIdOf(input: unknown): string {
  const raw = input as { proposal_id?: string; proposalId?: string }
  return raw.proposal_id ?? raw.proposalId ?? ''
}

export const approveSoulProposalUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = proposalIdOf(input)
    const row = ctx.db.select().from(agentSoulProposals).where(and(eq(agentSoulProposals.id, id), eq(agentSoulProposals.siteId, ctx.siteId))).get()
    return {
      proposalId: id,
      proposalStatus: row?.status ?? null,
      decidedBy: row?.decidedBy ?? null,
      decidedAt: row?.decidedAt ?? null,
      decisionNote: row?.decisionNote ?? null,
      soul: readSettings(siteRow(ctx).settings).soul,
    }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as { proposalId: string; proposalStatus: 'pending' | 'approved' | 'rejected' | 'superseded' | 'withdrawn' | null; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; soul: string | null }
    if (s.soul === null) {
      const site = siteRow(ctx)
      ctx.db.update(sites).set({ settings: { ...readSettings(site.settings), soul: null } }).where(eq(sites.id, ctx.siteId)).run()
      audit(ctx, actor, 'settings.soul.updated', { type: 'site', id: ctx.siteId }, { isDefault: true, via: 'undo' })
    } else {
      applySoul(ctx, actor, s.soul)
    }
    if (s.proposalStatus) {
      ctx.db
        .update(agentSoulProposals)
        .set({ status: s.proposalStatus, decidedBy: s.decidedBy, decidedAt: s.decidedAt, decisionNote: s.decisionNote })
        .where(eq(agentSoulProposals.id, s.proposalId))
        .run()
    }
  },
}

export const rejectSoulProposalUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = proposalIdOf(input)
    const row = ctx.db.select().from(agentSoulProposals).where(and(eq(agentSoulProposals.id, id), eq(agentSoulProposals.siteId, ctx.siteId))).get()
    return {
      proposalId: id,
      status: row?.status ?? null,
      decidedBy: row?.decidedBy ?? null,
      decidedAt: row?.decidedAt ?? null,
      decisionNote: row?.decisionNote ?? null,
    }
  },
  restore: (ctx, snap) => {
    const s = snap as { proposalId: string; status: 'pending' | 'approved' | 'rejected' | 'superseded' | 'withdrawn' | null; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null }
    if (!s.status) return
    ctx.db
      .update(agentSoulProposals)
      .set({ status: s.status, decidedBy: s.decidedBy, decidedAt: s.decidedAt, decisionNote: s.decisionNote })
      .where(eq(agentSoulProposals.id, s.proposalId))
      .run()
  },
}

export const updateBackupSettingsUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx) => backupSettingsSnapshot(ctx),
  restore: (ctx, snap, actor) => {
    const s = snap as { dir: string | null; encrypt: boolean }
    updateBackupSettings(ctx, actor, { dir: s.dir, encrypt: s.encrypt })
  },
}
