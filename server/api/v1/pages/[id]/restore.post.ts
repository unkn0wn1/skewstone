import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

/**
 * Builder bin Restore: undo the delete_page snapshot for this page.
 * undo_change only undoes a change the caller owns. This op finds that row by page id.
 * Authorized as page.restoreFromBin, then again as delete_page inside the snapshot undo.
 */
export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'restore_page_from_bin', {
    page_id: param(event, 'id'),
  }),
)
