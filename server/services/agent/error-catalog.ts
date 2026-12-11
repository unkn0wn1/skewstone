// Shared agent/chat failure catalog. Adapters format AppError through structuredError —
// one shape for MCP, agent REST and builder chat. Kept out of operations.ts to avoid
// import cycles with the AI harness.
import { AppError, type ErrorCode } from '../errors'

export interface ErrorDoc {
  code: ErrorCode
  http: number
  meaning: string
  recovery: string
  /** Short next steps an agent can take. */
  next: string[]
}

/** Machine-readable failure shared by MCP, agent REST and builder chat. */
export type StructuredError = {
  code: ErrorCode
  message: string
  fields?: { path: string; message: string }[]
  recovery?: string
  next?: string[]
  [key: string]: unknown
}

export const ERROR_CATALOG: ErrorDoc[] = [
  { code: 'validation_failed', http: 400, meaning: 'An input was missing, the wrong shape, or the edit would make a page or site part invalid.', recovery: 'Read `error.message` and `error.fields` (each has a `path` and a `message`). Fix exactly those inputs and call again. Nothing was changed.', next: ['Read error.fields', 'Fix those inputs', 'Call again'] },
  { code: 'unauthenticated', http: 401, meaning: 'The bearer token is missing, wrong, expired or revoked.', recovery: 'Do not retry. Tell the person the token is not valid and that the site owner must make a new one.', next: ['Stop', 'Tell the person the token is invalid'] },
  { code: 'forbidden', http: 403, meaning: 'This token may not do that: it is read-only, or the call came from an address the token does not allow.', recovery: 'Do not retry. Tell the person what you were trying to do and that the site owner needs to give the token draft access.', next: ['Stop', 'Tell the person what was refused'] },
  { code: 'not_found', http: 404, meaning: 'The page, section, menu item or change does not exist (or belongs to another token).', recovery: 'Look the thing up again with list_pages, get_page, get_site_part or list_changes and use the exact id or address returned.', next: ['list_pages / get_page / get_site_part / list_changes', 'Retry with the returned id'] },
  { code: 'conflict', http: 409, meaning: 'Someone else changed the same draft a moment ago.', recovery: 'Call get_page (or get_site_part) again to see the current content, then redo your edit on top of it.', next: ['get_page or get_site_part', 'Redo the edit on the current draft'] },
  { code: 'invalid_state', http: 409, meaning: 'The thing is in the wrong state for this: a published change cannot be edited, an empty change cannot be published.', recovery: 'Read `error.message`; it says what state it is in. Usually: wait, or start a new change by leaving out change_id, or ask a person.', next: ['Read error.message', 'Wait, omit change_id, or ask a person'] },
  { code: 'rate_limited', http: 429, meaning: 'This token has made too many calls.', recovery: 'Wait `error.retryAfterSeconds` seconds, then continue. Do not loop; batch edits into one change.', next: ['Wait error.retryAfterSeconds seconds', 'Batch edits; do not loop'] },
  { code: 'rule_denied', http: 403, meaning: 'A rule on this token forbids this kind of change (or, for publish_change, forbids publishing it). A deny rule with actions "*" also refuses a personality proposal and a plugin proposal.', recovery: 'Do not try to get around it by splitting the change or using another tool. Discard the change if you made one, and tell the person plainly what was refused and why. Repeated attempts pause the token.', next: ['Discard the change if open', 'Tell the person; do not retry another tool'] },
  { code: 'agent_paused', http: 403, meaning: 'This token, or all agent access to the site, is paused. A token is paused by an admin or automatically after repeated blocked attempts.', recovery: 'Do not retry. Tell the person the agent is paused and an admin can resume it.', next: ['Stop', 'Tell the person an admin must resume the agent'] },
  { code: 'no_matches', http: 422, meaning: 'Nothing matched what you asked to change.', recovery: 'Use search_content or find_links to see how the text or link is really written (spelling, formatting splits, a different address) and call again.', next: ['search_content or find_links', 'Call again with the real wording'] },
  { code: 'match_count_mismatch', http: 409, meaning: 'The number of matches differs from `expected_matches`. Nothing was changed.', recovery: 'Look at `error.found` and `error.actual`. If the real number makes sense, tell the person and call again with expected_matches set to it. If it is a surprise, stop and ask.', next: ['Read error.found and error.actual', 'Retry with expected_matches or ask the person'] },
  { code: 'internal', http: 500, meaning: 'Something went wrong on the server.', recovery: 'Retry once after a few seconds. If it fails again, stop and tell the person; give them the time and what you were doing.', next: ['Retry once after a few seconds', 'If it fails again, stop and tell the person'] },
]

/** One structured failure for every adapter. Built from AppError + ERROR_CATALOG only. */
export function structuredError(error: AppError): StructuredError {
  const doc = ERROR_CATALOG.find((e) => e.code === error.code)
  const body = error.toBody().error as Record<string, unknown>
  return {
    ...(body as StructuredError),
    ...(doc ? { recovery: doc.recovery, next: doc.next } : {}),
  }
}
