// Enabled providers for the login page. Display name and id only.
import { listOidcProviders } from '../../repos/oidc-providers'
import { demoMode } from '../demo-mode'
import { installOf } from '../install-db'
import type { ServiceCtx } from '../context'

export function listOidcLoginProviders(ctx: ServiceCtx): { providers: { id: string; displayName: string }[] } {
  if (demoMode()) return { providers: [] }
  return {
    providers: listOidcProviders(installOf(ctx))
      .filter((row) => row.enabled)
      .map((row) => ({ id: row.id, displayName: row.displayName })),
  }
}
