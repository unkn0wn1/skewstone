// One draft of a kit's look. Photos stay out. Pages stay as they are.
import { z } from 'zod'
import { SITE_KITS } from '../../../../shared/kits'
import { kitLook } from '../../../../shared/kits/payload'
import { reason } from '../../agent/schemas'
import { discardOpenChangeTitled, retitleChange } from '../../agent/changes'
import { setFooter, setHeader } from '../../agent/gateway'
import { undoBrandDraft } from '../../brand'
import { saveComponentSettings } from '../../components'
import { assertKitLookRights, requireKit, signedAgent } from '../../kits/look-rights'
import { editBrand } from '../brand/edit_brand'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const applyKitLookInput = z
  .object({
    kit: z.string().trim().min(1).max(40).meta({ description: 'A kit key from list_site_kits.', examples: ['atelier'] }),
    reason,
  })
  .strict()

export type ApplyKitLookInput = z.infer<typeof applyKitLookInput>

function applyLook(ctx: ServiceCtx, principal: Principal, input: ApplyKitLookInput) {
  const kit = requireKit(input.kit)
  const agent = signedAgent(ctx, principal)
  assertKitLookRights(agent, principal)
  const look = kitLook(kit, new Map(), ctx.now())
  const set = { ...look.edit_brand.set }
  delete set.logoMediaId
  const unset = (look.edit_brand.unset ?? []).filter((key) => key !== 'customCss' || kit.look.brand.customCss)
  editBrand.execute(ctx, principal, { set, ...(unset.length ? { unset } : {}), reason: input.reason })
  const header = setHeader(ctx, agent, { ...look.set_header, reason: input.reason })
  const done = setFooter(ctx, agent, { ...look.set_footer, change_id: header.change.id, reason: input.reason })
  for (const style of look.component_styles) saveComponentSettings(ctx, agent.actor, style.type, { defaults: style.defaults })
  const title = `Apply the ${kit.label} look`
  retitleChange(ctx, done.change.id, title)
  done.change.title = title
  return done
}

export const applyKitLook = defineOperation<ApplyKitLookInput>()({
  name: 'apply_kit_look',
  effect: 'write',
  demo: 'allow',
  input: applyKitLookInput,
  right: { kind: 'ladder', action: 'brand.edit' },
  reversibility: { kind: 'undo', undo: 'draft' },
  audit: { action: 'agent.change.created', targetType: 'change' },
  execute: (ctx, principal, input) => applyLook(ctx, principal, input),
  undo: (ctx, principal, input) => {
    const kit = SITE_KITS[input.kit as keyof typeof SITE_KITS]
    if (kit) discardOpenChangeTitled(ctx, signedAgent(ctx, principal), `Apply the ${kit.label} look`)
    return undoBrandDraft(ctx, principal.actor)
  },
})
