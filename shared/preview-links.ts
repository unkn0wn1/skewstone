// Subject of a preview link: a draft page, or an agent change.

export const PREVIEW_LINK_SUBJECTS = ['page', 'change'] as const
export type PreviewLinkSubject = (typeof PREVIEW_LINK_SUBJECTS)[number]
