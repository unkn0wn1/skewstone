// AI sessions and the thin builder-chat adapter. Every tool call: ADR 0012 checkToolCall
// (task / role / bound target), then invoke() with Principal { actor, via: 'chat', sessionId }.
// Business logic lives in OPERATIONS (see agent/chat-ops.ts aliases). See docs/12-ai-harness.md.
import { and, asc, eq, gte, sql } from 'drizzle-orm'
import { checkToolCall, canStartTask, TASKS, toolsFor, type TaskType } from '../../shared/ai-tasks'
import { newId } from '../../shared/ids'
import { aiMessages, aiSessions, media, pages, templates } from '../db/schema'
import { audit } from './audit'
import { iso, type ActingAs, type ServiceCtx } from './context'
import { AppError, forbidden, notFound, type ErrorCode } from './errors'
import { ERROR_CATALOG, structuredError, type StructuredError } from './agent/error-catalog'
import { sealDraft, createPage, requirePage } from './pages'

export type AiSession = typeof aiSessions.$inferSelect

export function startAiSession(ctx: ServiceCtx, actor: ActingAs, input: { taskType: TaskType; targetId?: string; template?: string }): AiSession {
  if (!canStartTask(actor.role, input.taskType)) throw forbidden("Your role can't use the assistant here.")
  const task = TASKS[input.taskType]
  let targetId = input.targetId
  if (input.taskType === 'new_page') {
    if (!targetId) targetId = createPage(ctx, actor, { title: 'Untitled page', template: input.template ?? 'standard', slug: `untitled-${Date.now().toString(36)}` }).page.id
    const page = requirePage(ctx, targetId)
    if (page.publishedVersionId || page.createdBy !== actor.id) throw new AppError('validation_failed', 'A new page task must start on your own new draft.')
  } else if (input.taskType === 'page_edit') {
    if (!targetId) throw new AppError('validation_failed', 'Say which page to edit.', [{ path: 'targetId', message: 'Needed.' }])
    requirePage(ctx, targetId)
  } else if (input.taskType === 'template') {
    if (!targetId || !ctx.db.select().from(templates).where(and(eq(templates.id, targetId), eq(templates.siteId, ctx.siteId))).get()) throw notFound('That page type')
  } else if (input.taskType === 'alt_text') {
    if (!targetId || !ctx.db.select().from(media).where(and(eq(media.id, targetId), eq(media.siteId, ctx.siteId))).get()) throw notFound('That photo')
  } else if (!targetId) {
    throw new AppError('validation_failed', 'Say which brand pack or theme.', [{ path: 'targetId', message: 'Needed.' }])
  }
  const existing = ctx.db
    .select()
    .from(aiSessions)
    .where(and(eq(aiSessions.siteId, ctx.siteId), eq(aiSessions.userId, actor.id), eq(aiSessions.taskType, input.taskType), eq(aiSessions.targetId, targetId!), eq(aiSessions.state, 'active')))
    .get()
  if (existing) return existing

  const session: AiSession = {
    id: newId('aiSession', ctx.now().getTime()),
    siteId: ctx.siteId,
    userId: actor.id,
    taskType: input.taskType,
    targetType: task.targetType,
    targetId: targetId!,
    state: 'active',
    model: null,
    tokensIn: 0,
    tokensOut: 0,
    costMicros: 0,
    createdAt: iso(ctx),
    endedAt: null,
  }
  ctx.db.insert(aiSessions).values(session).run()
  audit(ctx, actor, 'ai.session_started', { type: task.targetType, id: session.targetId }, { sessionId: session.id, taskType: input.taskType })
  return session
}

export function getAiSession(ctx: ServiceCtx, actor: ActingAs, id: string): AiSession {
  const s = ctx.db.select().from(aiSessions).where(and(eq(aiSessions.id, id), eq(aiSessions.siteId, ctx.siteId))).get()
  if (!s || s.userId !== actor.id) throw notFound('That assistant session')
  return s
}

export function findActiveAiSession(ctx: ServiceCtx, actor: ActingAs, taskType: TaskType, targetId: string): AiSession | null {
  return (
    ctx.db
      .select()
      .from(aiSessions)
      .where(and(eq(aiSessions.siteId, ctx.siteId), eq(aiSessions.userId, actor.id), eq(aiSessions.taskType, taskType), eq(aiSessions.targetId, targetId), eq(aiSessions.state, 'active')))
      .get() ?? null
  )
}

export function listAiMessages(ctx: ServiceCtx, sessionId: string) {
  return ctx.db.select().from(aiMessages).where(eq(aiMessages.sessionId, sessionId)).orderBy(asc(aiMessages.createdAt)).all()
}

export function appendAiMessage(ctx: ServiceCtx, sessionId: string, role: 'user' | 'assistant' | 'tool', content: Record<string, unknown>) {
  const id = newId('aiMessage', ctx.now().getTime())
  ctx.db.insert(aiMessages).values({ id, siteId: ctx.siteId, sessionId, role, content, createdAt: iso(ctx) }).run()
  return id
}

export function addAiUsage(ctx: ServiceCtx, sessionId: string, tokensIn: number, tokensOut: number, costMicros: number, model?: string) {
  const session = ctx.db.select().from(aiSessions).where(eq(aiSessions.id, sessionId)).get()
  if (!session) return
  ctx.db
    .update(aiSessions)
    .set({
      tokensIn: session.tokensIn + tokensIn,
      tokensOut: session.tokensOut + tokensOut,
      costMicros: session.costMicros + costMicros,
      ...(model ? { model } : {}),
    })
    .where(eq(aiSessions.id, sessionId))
    .run()
}

/** Sum of costMicros for sessions created in the current UTC month. */
export function monthCostMicros(ctx: ServiceCtx): number {
  const now = ctx.now()
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  const row = ctx.db
    .select({ n: sql<number>`coalesce(sum(${aiSessions.costMicros}), 0)` })
    .from(aiSessions)
    .where(and(eq(aiSessions.siteId, ctx.siteId), gte(aiSessions.createdAt, start)))
    .get()
  return Number(row?.n ?? 0)
}

export type ToolResult = { ok: true; result: unknown } | { ok: false; error: StructuredError }

function toolRefusedError(message: string): StructuredError {
  const code: ErrorCode = 'forbidden'
  const doc = ERROR_CATALOG.find((e) => e.code === code)
  return { code, message, ...(doc ? { recovery: doc.recovery, next: doc.next } : {}) }
}

/**
 * Chat tool names available for this session: task allowlist (ADR 0012) ∩ registry ops the actor may call.
 * Dynamic import avoids ai ↔ operations ↔ ai-loop cycle.
 */
export async function chatToolsAvailable(ctx: ServiceCtx, actor: ActingAs, session: AiSession): Promise<readonly string[]> {
  const { OPERATION_BY_NAME, onSurface } = await import('./agent/operations')
  const { canCallAsActor } = await import('./agent/discovery')
  const { registryNameForChatTool } = await import('./agent/chat-ops')
  return toolsFor(actor.role, session.taskType).filter((tool) => {
    const opName = registryNameForChatTool(tool)
    const o = OPERATION_BY_NAME.get(opName)
    return !!o && onSurface(o, 'chat') && canCallAsActor(actor, o)
  })
}

/** Run one tool call for an AI session. Never throws for model mistakes: returns an error the model can read and fix. */
export async function runTool(ctx: ServiceCtx, actor: ActingAs, sessionId: string, tool: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  const session = getAiSession(ctx, actor, sessionId)
  const callTargetId = typeof args.pageId === 'string' ? args.pageId : undefined
  const decision = checkToolCall({ role: actor.role, session, userId: actor.id, tool, callTargetType: callTargetId ? 'page' : undefined, callTargetId })
  const asAi: ActingAs = { ...actor, aiSessionId: session.id }
  if (!decision.ok) {
    audit(ctx, asAi, 'ai.tool_refused', { type: session.targetType, id: session.targetId }, { tool, reason: decision.reason, via: 'chat' })
    return { ok: false, error: toolRefusedError(decision.reason) }
  }

  const { chatPrincipal, invoke, OPERATION_BY_NAME, onSurface } = await import('./agent/operations')
  const { canCallAsActor } = await import('./agent/discovery')
  const { bindChatSession, chatArgsToInvoke, registryNameForChatTool } = await import('./agent/chat-ops')

  const opName = registryNameForChatTool(tool)
  const o = OPERATION_BY_NAME.get(opName)
  if (!o || !onSurface(o, 'chat') || !canCallAsActor(asAi, o)) {
    audit(ctx, asAi, 'ai.tool_refused', { type: session.targetType, id: session.targetId }, { tool, reason: 'not allowed', via: 'chat' })
    return { ok: false, error: toolRefusedError(`The "${tool}" tool isn't available for your role.`) }
  }

  try {
    const { name, input } = chatArgsToInvoke(tool, args, session)
    const principal = bindChatSession(chatPrincipal(asAi, session.id), session)
    const result = await Promise.resolve(invoke(ctx, principal, name, input))
    audit(ctx, asAi, 'ai.tool', { type: session.targetType, id: session.targetId }, { tool, via: 'chat' })
    return { ok: true, result }
  } catch (error) {
    if (error instanceof AppError) {
      audit(ctx, asAi, 'ai.tool_failed', { type: session.targetType, id: session.targetId }, { tool, code: error.code, via: 'chat' })
      return { ok: false, error: structuredError(error) }
    }
    throw error
  }
}

/** End of an AI turn: seal the AI's snapshot so it shows as one entry in History. */
export function endAiTurn(ctx: ServiceCtx, actor: ActingAs, sessionId: string) {
  const session = getAiSession(ctx, actor, sessionId)
  if (session.targetType === 'page') sealDraft(ctx, session.targetId, { ...actor, aiSessionId: session.id }, 'ai')
}

/** Stop a session (the Stop button, or closing the task). Its changes stay in the draft as one AI version. */
export function cancelAiSession(ctx: ServiceCtx, actor: ActingAs, sessionId: string) {
  const session = getAiSession(ctx, actor, sessionId)
  if (session.state === 'ended') return session
  if (session.targetType === 'page') {
    const page = ctx.db.select({ id: pages.id, deletedAt: pages.deletedAt }).from(pages).where(eq(pages.id, session.targetId)).get()
    if (page && !page.deletedAt) sealDraft(ctx, session.targetId, { ...actor, aiSessionId: session.id }, 'ai')
  }
  ctx.db.update(aiSessions).set({ state: 'ended', endedAt: iso(ctx) }).where(eq(aiSessions.id, session.id)).run()
  audit(ctx, actor, 'ai.session_cancelled', { type: session.targetType, id: session.targetId }, { sessionId: session.id })
  return { ...session, state: 'ended' as const, endedAt: iso(ctx) }
}
