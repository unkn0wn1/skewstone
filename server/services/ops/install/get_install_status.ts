// Install-wide system status. databasePath is the data directory, not one site's file.
import { z } from 'zod'
import { installSystemStatus } from '../../system'
import { cutToPin, tokenSitePin } from '../../token-pin'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const getInstallStatusInput = z.object({}).strict()

export type GetInstallStatusInput = z.infer<typeof getInstallStatusInput>

export const getSystemStatus = defineOperation<GetInstallStatusInput>()({
  name: 'get_system_status',
  effect: 'read',
  demo: 'allow',
  input: getInstallStatusInput,
  right: { kind: 'ladder', action: 'system.read', target: [{ kind: 'operator_only' }] },
  audit: { action: 'install.status_read', targetType: 'install' },
  execute: (ctx: ServiceCtx, principal: Principal) => {
    const status = installSystemStatus(ctx)
    return { ...status, sites: cutToPin(status.sites, tokenSitePin(ctx, principal)) }
  },
})
