import type { WorkflowState } from '#shared/workflow'
import type { FieldIssue } from '#shared/issues'
import type { SitePartDoc, SitePartKind } from '#shared/site-parts'

export interface SitePartListItem {
  id: string
  kind: SitePartKind
  key: string
  label: string
  state: WorkflowState
  isLive: boolean
  hasUnpublishedChanges: boolean
  updatedAt: string
}

export interface SitePartDetail {
  part: {
    id: string
    kind: SitePartKind
    key: string
    label: string
    workflowState: WorkflowState
    publishedVersionId: string | null
    draftVersionId: string | null
    draftRevision: number
  }
  doc: SitePartDoc
  revision: number
  review: { id: string } | null
  checks: { blocking: FieldIssue[]; warnings: FieldIssue[] }
  affordances?: { edit_site_part: boolean }
}

export interface PageOption {
  id: string
  title: string
  path: string | null
  state: WorkflowState
}

export const KIND_LABELS: Record<SitePartKind, string> = {
  header: 'Header',
  footer: 'Footer',
  menu: 'Menu',
  banner: 'Banner',
}

export function sitePartSaveReason(kind: string, name: string | undefined, autosave: boolean): string {
  const word = kind.trim().toLowerCase() || 'part'
  const trimmed = name?.trim()
  const named = trimmed && trimmed.toLowerCase() !== word ? ` "${trimmed}"` : ''
  return `${autosave ? 'Autosaved' : 'Saved'} ${word}${named} in the site-part editor`
}

export const SOCIAL_LABELS: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  x: 'X',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  bluesky: 'Bluesky',
  threads: 'Threads',
}
