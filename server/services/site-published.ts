// install.db sites.last_published_at. Set when a release becomes the live one.
import { setLastPublishedAt } from '../repos/install-sites'
import { iso, type ServiceCtx } from './context'
import { maybeInstallOf } from './install-db'

export function noteSitePublished(ctx: ServiceCtx): void {
  const install = maybeInstallOf(ctx)
  if (!install) return
  setLastPublishedAt(install, ctx.siteId, iso(ctx))
}
