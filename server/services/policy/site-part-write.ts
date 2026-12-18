// Which right a site-part write needs. The operation declares the minimum; this raises it when the document changes the look.
import { can, type Action } from '../../../shared/roles'
import { sitePartWriteNeedsDesign, type SitePartDoc, type SitePartKind } from '../../../shared/site-parts'
import type { ActingAs } from '../context'
import { forbidden } from '../errors'
import { SITE_PART_CONTENT_REFUSAL, SITE_PART_EDIT_REFUSAL } from './authorise'

export function sitePartWriteAction(kind: SitePartKind, before: SitePartDoc, after: SitePartDoc): Action {
  return sitePartWriteNeedsDesign(kind, before, after) ? 'sitePart.edit' : 'sitePart.content'
}

/** Refuse before any site-part lookup when the person cannot change words on one. */
export function assertMayStartSitePartWrite(actor: ActingAs): void {
  if (!can(actor, 'sitePart.content')) throw forbidden(SITE_PART_CONTENT_REFUSAL)
}

/** Refuse when this document change needs a right the person does not have. */
export function assertMayWriteSitePart(actor: ActingAs, kind: SitePartKind, before: SitePartDoc, after: SitePartDoc): void {
  const action = sitePartWriteAction(kind, before, after)
  if (!can(actor, action)) throw forbidden(action === 'sitePart.edit' ? SITE_PART_EDIT_REFUSAL : SITE_PART_CONTENT_REFUSAL)
}

/** Taking a header off the site changes the look. Other parts follow the content right. */
export function assertMayUnpublishSitePart(actor: ActingAs, kind: SitePartKind): void {
  if (kind === 'header') {
    if (!can(actor, 'sitePart.edit')) throw forbidden(SITE_PART_EDIT_REFUSAL)
    return
  }
  assertMayStartSitePartWrite(actor)
}
