// Archive and restore a site, and the install-wide site list. Edge rewrite is part of the same write.
import { AppError } from './errors'
import { installOf } from './install-db'
import { countActiveSites, findInstallSite, listInstallSites, setInstallSiteStatus, type InstallSiteRow } from '../repos/install-sites'
import { syncEdgeConfig } from './multisite/edge-sync'
import { useMultisite } from './multisite/state'
import type { ServiceCtx } from './context'

export function installSites(ctx: ServiceCtx): InstallSiteRow[] {
  return listInstallSites(installOf(ctx))
}

export function changeSiteStatus(ctx: ServiceCtx, siteId: string, status: 'active' | 'archived'): InstallSiteRow {
  const install = installOf(ctx)
  const site = findInstallSite(install, siteId)
  if (!site || (site.status !== 'active' && site.status !== 'archived')) throw new AppError('not_found', 'That site was not found.')
  if (site.status === status) return site
  if (status === 'archived' && countActiveSites(install) < 2) {
    throw new AppError('invalid_state', 'The last active site cannot be archived.')
  }
  setInstallSiteStatus(install, siteId, status)
  const ms = useMultisite()
  if (ms) syncEdgeConfig(ms)
  return findInstallSite(install, siteId)!
}
