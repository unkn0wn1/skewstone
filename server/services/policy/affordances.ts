// What the page editor may offer. The same checks binPage and unpublishPage enforce, plus the
// screen rule that a live page shows Delete disabled until it is offline.
import { can, type Actor } from '../../../shared/roles'
import type { PageAffordances } from '../../../shared/capabilities'
import type { WorkflowState } from '../../../shared/workflow'

export interface PageAffordancePage {
  workflowState: WorkflowState
  publishedVersionId: string | null
  isSystem: boolean
  createdBy: string
  wasUnpublished: boolean
}

const DELETE_HINT = 'Take it offline first.'

/** binPage with takeOffline, before it looks at child pages and inbound links. */
function mayBin(actor: Actor, page: PageAffordancePage): boolean {
  if (page.isSystem) return false
  const live = page.publishedVersionId !== null
  if (live && !can(actor, 'page.unpublish')) return false
  const ownNeverPublished = page.createdBy === actor.id && !live && !page.wasUnpublished
  return ownNeverPublished || can(actor, 'page.restoreFromBin')
}

export function pageAffordances(actor: Actor, page: PageAffordancePage): PageAffordances {
  const live = page.publishedVersionId !== null
  const publishing = page.workflowState === 'approved'
  const takeOffline = live && !page.isSystem && !publishing && can(actor, 'page.unpublish')
  const mayDelete = mayBin(actor, page) && !publishing
  return {
    takeOffline,
    delete: mayDelete && !live,
    deleteHint: mayDelete && live ? DELETE_HINT : null,
  }
}
