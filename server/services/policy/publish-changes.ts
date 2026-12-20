// Publishing several changes: a token publishes its own; a person publishing someone else's needs settings.manage.
import { can } from '../../../shared/roles'
import { findChange } from '../../repos/changes'
import type { Principal } from '../agent/principal'
import type { ServiceCtx } from '../context'
import { forbidden } from '../errors'

export function assertMayPublishChanges(ctx: ServiceCtx, principal: Principal, changeIds: string[]): void {
  if (principal.tokenId) return
  for (const id of changeIds) {
    const row = findChange(ctx.db, ctx.siteId, id)
    if (!row) continue
    const ownBuilderChange = row.tokenId == null && row.ownerUserId === principal.actor.id
    if (!ownBuilderChange && !can(principal.actor, 'settings.manage')) {
      throw forbidden('Only an admin can publish another person\'s change.')
    }
  }
}
