// ADR 0012 session binding: each AI session is one task bound to one target.
// `tools` lists chat tool names (aliases into OPERATIONS — see server/services/agent/chat-ops.ts).
// This is only a filter/view over the registry, not a second dispatcher.
import { atLeast, type Role } from './roles'

export const TASK_TYPES = ['new_page', 'page_edit', 'template', 'brand_design', 'alt_text'] as const
export type TaskType = (typeof TASK_TYPES)[number]

export type TargetType = 'page' | 'template' | 'brand' | 'media'

/** Chat names for page-edit sessions (alias → registry ops in chat-ops CHAT_ALIASES). */
const PAGE_EDIT_TOOLS = [
  'list_blocks',
  'get_page',
  'add_block',
  'update_props',
  'move_block',
  'remove_block',
  'search_media',
  'request_upload',
  'crop_media',
  'list_embeds',
  'set_seo',
  'preview_screenshot',
  'run_checks',
  'publish',
  'remember',
] as const

export const TASKS: Record<TaskType, { targetType: TargetType; minRole: Role; tools: readonly string[] }> = {
  new_page: { targetType: 'page', minRole: 'publisher', tools: [...PAGE_EDIT_TOOLS, 'list_templates', 'create_draft', 'set_meta'] },
  page_edit: { targetType: 'page', minRole: 'publisher', tools: [...PAGE_EDIT_TOOLS, 'set_meta'] },
  template: { targetType: 'template', minRole: 'designer', tools: ['get_template', 'list_blocks', 'set_template_rules', 'preview_screenshot', 'publish', 'remember'] },
  brand_design: { targetType: 'brand', minRole: 'designer', tools: ['get_brand', 'set_brand_tokens', 'list_themes', 'preview_screenshot', 'run_contrast_checks', 'publish', 'remember'] },
  alt_text: { targetType: 'media', minRole: 'publisher', tools: [] },
}

/**
 * Capabilities no one has in the product (nobody can run server code, fetch a URL for the server or send arbitrary
 * email from the builder), so no assistant task has them either. This is not an AI gate: what a person can do (menus,
 * CSS, settings, users, plugins ...) the agent gateway offers as "Manage the site" tools through the owner's own right.
 * A builder assistant session stays bound to the one page, template, brand or image it was opened for (ADR 0012): that
 * is focus for the chat, not a permission. Wider work is done through an agent token (ADR 0005, amended 2 Dec 2026).
 */
export const NEVER_TOOLS = ['run_code', 'fetch_url', 'send_email', 'write_html']

export function canStartTask(role: Role, task: TaskType): boolean {
  return atLeast(role, TASKS[task].minRole)
}

export function toolsFor(role: Role, task: TaskType): readonly string[] {
  return canStartTask(role, task) ? TASKS[task].tools : []
}

export interface ToolCallCheck {
  role: Role
  session: { taskType: TaskType; targetType: TargetType; targetId: string; userId: string; state: 'active' | 'parked' | 'ended' }
  userId: string
  tool: string
  /** The target the call wants to act on, if it names one. Defaults to the session's target. */
  callTargetType?: TargetType
  callTargetId?: string
}

export type ToolCallDecision = { ok: true } | { ok: false; reason: string }

/** Adapter-level ADR 0012 check: session owner, state, task allowlist, bound target. Rights still come from can() via invoke. */
export function checkToolCall(c: ToolCallCheck): ToolCallDecision {
  if (c.session.userId !== c.userId) return { ok: false, reason: 'This assistant session belongs to someone else.' }
  if (c.session.state !== 'active') return { ok: false, reason: 'This assistant session has ended.' }
  if (!canStartTask(c.role, c.session.taskType)) return { ok: false, reason: 'Your role cannot use this kind of assistant task.' }
  if (!TASKS[c.session.taskType].tools.includes(c.tool)) {
    return { ok: false, reason: `The "${c.tool}" tool isn't available when ${describeTask(c.session.taskType)}.` }
  }
  const type = c.callTargetType ?? c.session.targetType
  const id = c.callTargetId ?? c.session.targetId
  if (type !== c.session.targetType || id !== c.session.targetId) {
    return { ok: false, reason: 'This assistant session can only change the one thing it was opened for.' }
  }
  return { ok: true }
}

function describeTask(task: TaskType): string {
  switch (task) {
    case 'new_page':
      return 'making a new page'
    case 'page_edit':
      return 'editing a page'
    case 'template':
      return 'editing a page type'
    case 'brand_design':
      return 'editing the brand and design'
    case 'alt_text':
      return 'suggesting alt text'
  }
}
