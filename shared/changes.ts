// Status of a site change (content draft or manage snapshot).

export const CHANGE_STATUSES = ['open', 'publishing', 'published', 'discarded', 'undone', 'failed'] as const
export type ChangeStatus = (typeof CHANGE_STATUSES)[number]
