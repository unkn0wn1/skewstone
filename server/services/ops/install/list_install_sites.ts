// Every site on the install, including archived. The switcher list stays list_sites.
import { z } from 'zod'
import { installSites } from '../../install-status'
import { cutToPin, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const listInstallSitesInput = z.object({}).strict()

export type ListInstallSitesInput = z.infer<typeof listInstallSitesInput>

export const listInstallSitesOp = defineOperation<ListInstallSitesInput>()({
  name: 'list_install_sites',
  effect: 'read',
  demo: 'allow',
  input: listInstallSitesInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  audit: { action: 'install.sites_listed', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal) => ({
    sites: cutToPin(installSites(ctx), tokenSitePin(ctx, principal)).map((site) => ({
      id: site.id,
      slug: site.slug,
      name: site.name,
      status: site.status,
      primaryHost: site.primaryHost,
      lastPublishedAt: site.lastPublishedAt,
    })),
  }),
})
