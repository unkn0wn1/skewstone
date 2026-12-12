import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, param, requireActor } from '../../../../utils/api'

/**
 * Builder bin Restore: undo the delete_page snapshot for this page (no separate restore MCP op).
 * Same outcome as undo_change on that row; authorized as page.restoreFromBin + delete_page.
 */
export default defineApi((event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'restore_page_from_bin', {
    page_id: param(event, 'id'),
  }),
)
