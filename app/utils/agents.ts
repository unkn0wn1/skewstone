// Types and small helpers for Settings > Agents (the agent gateway, ADR 0018).
import type { TokenAffordances } from '#shared/capabilities'
/** Only deny rules exist now: a rule narrows what a token may do. Old publish and review rules are dropped on read. */
export type RuleResult = 'deny'

export interface AgentRule {
  id: string
  label: string
  actions: '*' | string[]
  targets: { pageTemplates?: string[]; pagePaths?: string[]; siteParts?: string[] }
  result: RuleResult
}

export interface AgentTokenItem {
  id: string
  name: string
  prefix: string
  access: 'read' | 'draft'
  status: 'active' | 'paused' | 'revoked'
  pausedReason: string | null
  rules: AgentRule[]
  limits: Record<string, number>
  ipAllow: string[] | null
  expiresAt: string | null
  createdAt: string
  lastUsedAt: string | null
  lastUsedIp: string | null
  /** null: every site the owner can open, including ones they can open later. A list is only those sites. */
  siteIds?: string[] | null
  ownerUserId?: string
  /** Whether this person may set the site list to every site the owner can open. */
  affordances?: TokenAffordances
  /** Names for siteIds. null when the token is not pinned. */
  sites?: { id: string; slug: string; name: string }[] | null
  kind?: 'bearer' | 'oauth'
  clientName?: string | null
  redirectHost?: string | null
}

export interface AgentChangeItem {
  id: string
  title: string
  status: 'open' | 'publishing' | 'published' | 'discarded' | 'undone' | 'failed'
  reason: string
  tokenId: string | null
  tokenName: string
  createdAt: string
  publishedAt: string | null
  undoOf: string | null
  undoable?: boolean
  targets: { type: 'page' | 'site_part'; id: string; label: string; path: string | null }[]
  publishStatus?: 'queued' | 'publishing' | 'live'
  publishMessage?: string
}

export interface AgentAuditItem {
  id: string
  at: string
  actorType: string
  actorId: string | null
  action: string
  targetType: string | null
  targetId: string | null
  details: Record<string, unknown> | null
  tokenName: string | null
}

export interface RulePreset {
  key: string
  label: string
  access: 'read' | 'draft'
  description: string
  rules: Partial<AgentRule>[]
}

export interface ActionInfo {
  key: string
  label: string
}

export const SITE_PART_OPTIONS = [
  { key: 'header', label: 'Header' },
  { key: 'footer', label: 'Footer' },
  { key: 'menu', label: 'Menu' },
  { key: 'banner', label: 'Banner' },
]

export const CHANGE_STATUS_LABELS: Record<AgentChangeItem['status'], string> = {
  open: 'Draft',
  publishing: 'Publishing',
  published: 'Live',
  discarded: 'Discarded',
  undone: 'Undone',
  failed: 'Failed to publish',
}

/** A rule as the editor holds it: every field a plain string or boolean so inputs bind directly. */
export interface RuleDraft {
  id?: string
  label: string
  allActions: boolean
  actions: string[]
  pagePaths: string
  pageTemplates: string
  siteParts: string[]
}

const list = (text: string) => text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)

export function emptyRule(): RuleDraft {
  return { label: '', allActions: false, actions: [], pagePaths: '', pageTemplates: '', siteParts: [] }
}

export function draftFromRule(rule: Partial<AgentRule>): RuleDraft {
  const t = rule.targets ?? {}
  return {
    id: rule.id,
    label: rule.label ?? '',
    allActions: rule.actions === '*',
    actions: Array.isArray(rule.actions) ? [...rule.actions] : [],
    pagePaths: (t.pagePaths ?? []).join(', '),
    pageTemplates: (t.pageTemplates ?? []).join(', '),
    siteParts: [...(t.siteParts ?? [])],
  }
}

/** The rule object the API takes. Empty fields are left out so the defaults apply. */
export function ruleFromDraft(d: RuleDraft): Record<string, unknown> {
  const targets: Record<string, unknown> = {}
  if (list(d.pagePaths).length) targets.pagePaths = list(d.pagePaths)
  if (list(d.pageTemplates).length) targets.pageTemplates = list(d.pageTemplates)
  if (d.siteParts.length) targets.siteParts = d.siteParts
  return { ...(d.id ? { id: d.id } : {}), label: d.label.trim(), actions: d.allActions ? '*' : d.actions, targets, result: 'deny' }
}

/** One sentence a person can check, for a rule. */
export function describeRule(rule: AgentRule, actionLabels: Record<string, string> = {}): string {
  const what = rule.actions === '*' ? 'any kind of change' : rule.actions.map((a) => actionLabels[a]?.split(' (')[0]?.toLowerCase() ?? a).join(', ')
  const t = rule.targets
  const where = [t.pagePaths?.length ? `pages ${t.pagePaths.join(', ')}` : '', t.pageTemplates?.length ? `page types ${t.pageTemplates.join(', ')}` : '', t.siteParts?.length ? t.siteParts.join(', ') : ''].filter(Boolean).join(' and ') || 'anywhere'
  return `Refused: ${what} on ${where}.`
}

/** "All your sites", or the site names. A missing list means the token is not pinned. */
export function tokenWorksOn(siteIds: string[] | null | undefined, known: { id: string; name: string }[] = [], own = true): string {
  if (siteIds == null) return own ? 'All your sites' : 'All sites its owner can open'
  const names = siteIds.map((id) => known.find((site) => site.id === id)?.name || id)
  return names.length ? names.join(', ') : 'No sites'
}

/** What the token form will save, said before the person mints or saves. */
export function tokenReachSentence(choice: { allSites: boolean; siteNames: string[]; own?: boolean }): string {
  const own = choice.own !== false
  if (choice.allSites) {
    return own
      ? 'This token will work on all your sites, including sites you can open later.'
      : 'This token works on all sites its owner can open, including sites they can open later.'
  }
  if (!choice.siteNames.length) return 'Pick at least one site. A limited token works only on the sites you name, and not on a site joined later.'
  const who = own ? 'you join' : 'its owner joins'
  return `This token will work only on ${choice.siteNames.join(', ')}. It will not follow a site ${who} later.`
}

export function when(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never'
}

/** Plain words for an audit action. Unknown actions are shown as they are. */
export const AUDIT_LABELS: Record<string, string> = {
  'agent.token.created': 'Token made',
  'agent.token.updated': 'Token changed',
  'agent.token.revoked': 'Token revoked',
  'agent.token.always_allow_on': 'Always-allow switched on (old setting)',
  'agent.token.always_allow_off': 'Always-allow switched off (old setting)',
  'agent.token.auto_paused': 'Token paused automatically',
  'agent.paused_all': 'All agents paused',
  'agent.resumed_all': 'All agents resumed',
  'agent.change.created': 'Agent started a change',
  'agent.call.blocked': 'Blocked attempt',
  'agent.change.edited': 'Agent made a draft',
  'agent.change.published': 'Agent published',
  'agent.change.review_requested': 'Agent asked for approval (old setting)',
  'agent.change.discarded': 'Agent discarded a draft',
  'agent.change.undone': 'Change undone',
  'agent.webhook.updated': 'Alert settings changed',
  'agent.webhook.test': 'Test alert sent',
  'review.approved_by_rule': 'Approved by a rule (old setting)',
  'review.approved_admin_undo': 'Undo approved by an admin (old setting)',
}

const DAY_MS = 86_400_000
/** Days a new token lasts when the days box is left empty (TOKEN_DEFAULT_EXPIRY_DAYS on the server, ADR 0036). */
const DEFAULT_EXPIRY_DAYS = 90

const dayText = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const inDays = (days: number, now: Date) =>
  `This key expires in ${days} ${days === 1 ? 'day' : 'days'} (${dayText(new Date(now.getTime() + days * DAY_MS))}).`
const stored = (expiresAt: string | null) => (expiresAt ? `This key expires on ${dayText(new Date(expiresAt))}.` : 'This key never expires.')

/** What the token form's expiry choice will save, as one sentence. Mirrors expiryFields() and the server's 90-day default. */
export function expirySentence(
  choice: { editing: boolean; keepExpiry: boolean; never: boolean; days: string | number },
  currentExpiresAt: string | null,
  now: Date = new Date(),
): string {
  if (choice.editing && choice.keepExpiry) return stored(currentExpiresAt)
  if (choice.never) return 'This key never expires.'
  const days = String(choice.days).trim()
  if (days === '') return choice.editing ? stored(currentExpiresAt) : inDays(DEFAULT_EXPIRY_DAYS, now)
  const n = Number(days)
  if (!Number.isInteger(n) || n < 1) return ''
  return inDays(n, now)
}
