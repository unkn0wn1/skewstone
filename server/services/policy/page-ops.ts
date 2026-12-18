// Page drafts stay page.edit. A batch that restyles a section also needs block.css.
import { can } from '../../../shared/roles'
import type { InternalOp } from '../../../shared/ops'
import type { ActingAs } from '../context'
import { forbidden } from '../errors'
import { BLOCK_CSS_REFUSAL } from './authorise'

export function assertPageOps(actor: ActingAs, ops: InternalOp[]): void {
  if (!can(actor, 'page.edit')) throw forbidden()
  if (ops.some((op) => op.op === 'set_block_css') && !can(actor, 'block.css')) throw forbidden(BLOCK_CSS_REFUSAL)
}
