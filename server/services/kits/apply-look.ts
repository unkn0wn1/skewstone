// One draft of a kit's look. Photos stay out. Pages stay as they are.
import { eq } from 'drizzle-orm'
import { SITE_KITS } from '../../../shared/kits'
import { kitLook } from '../../../shared/kits/payload'
import { can } from '../../../shared/roles'
import { changes } from '../../db/schema'
import { agentPrincipal } from '../agent/principal'
import { contentDenialUnscoped } from '../agent/discovery'
import { setFooter, setHeader } from '../agent/gateway'
import { tokenRules, type SignedInAgent } from '../agent/tokens'
import { saveComponentSettings } from '../components'
import type { ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'
import { editBrand } from '../ops/brand/edit_brand'

export function applyKitLook(ctx: ServiceCtx, agent: SignedInAgent, input: { kit: string; reason: string }) {
  const kit = SITE_KITS[input.kit as keyof typeof SITE_KITS]
  if (!kit) throw new AppError('not_found', `There is no kit called "${input.kit}". list_site_kits has the keys.`)
  const rules = tokenRules(agent.token)
  if (contentDenialUnscoped(rules, 'edit_header') || contentDenialUnscoped(rules, 'edit_footer')) throw forbidden('change the header and footer')
  if (!can(agent.actor, 'brand.edit')) throw forbidden('change the brand')
  if (!can(agent.actor, 'template.edit')) throw forbidden('set defaults for new sections')

  const look = kitLook(kit, new Map(), ctx.now())
  const set = { ...look.edit_brand.set }
  delete set.logoMediaId
  const unset = (look.edit_brand.unset ?? []).filter((key) => key !== 'customCss' || kit.look.brand.customCss)
  editBrand.execute(ctx, agentPrincipal(agent, 'rest'), { set, ...(unset.length ? { unset } : {}), reason: input.reason })

  const header = setHeader(ctx, agent, { ...look.set_header, reason: input.reason })
  const done = setFooter(ctx, agent, { ...look.set_footer, change_id: header.change.id, reason: input.reason })
  for (const style of look.component_styles) {
    saveComponentSettings(ctx, agent.actor, style.type, { defaults: style.defaults })
  }

  const title = `Apply the ${kit.label} look`
  ctx.db.update(changes).set({ title }).where(eq(changes.id, done.change.id)).run()
  done.change.title = title
  return done
}
