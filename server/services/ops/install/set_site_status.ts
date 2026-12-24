// Archive a site or put it back. Files, tokens and memberships stay. The edge drops an archived host.
import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { audit } from '../../audit'
import { changeSiteStatus } from '../../install-status'
import { assertSiteInPin, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const setSiteStatusInput = z.object({
  site_id: z.string().trim().min(1).max(80).meta({ description: 'The site id from list_install_sites.', examples: ['site_01K'] }),
  status: z.enum(['active', 'archived']).meta({ description: 'archived takes the site off the public host and the switcher. active puts it back.' }),
  reason,
}).strict()

export type SetSiteStatusInput = z.infer<typeof setSiteStatusInput>

export const setSiteStatus = defineOperation<SetSiteStatusInput>()({
  name: 'set_site_status',
  effect: 'write',
  demo: { deny: 'Site status changes are turned off on the public demo.' },
  input: setSiteStatusInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  reversibility: { kind: 'none', reason: 'A user-level switch. Restore with set_site_status status active. Files are kept.' },
  audit: { action: 'site.status_changed', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SetSiteStatusInput) => {
    assertSiteInPin(tokenSitePin(ctx, principal), input.site_id)
    const site = changeSiteStatus(ctx, input.site_id, input.status)
    audit(ctx, principal.actor, input.status === 'archived' ? 'site.archived' : 'site.restored', { type: 'site', id: site.id }, { reason: input.reason, slug: site.slug })
    return { id: site.id, slug: site.slug, name: site.name, status: site.status, primaryHost: site.primaryHost, lastPublishedAt: site.lastPublishedAt }
  },
})
