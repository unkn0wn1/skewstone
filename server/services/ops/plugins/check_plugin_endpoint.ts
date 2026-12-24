// Check a backend reply the caller already fetched. The builder does not fetch the address.
import { z } from 'zod'
import { checkPluginEndpointReply } from '../../plugins/lifecycle'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const checkPluginEndpointInput = z.object({
  plugin_id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/).meta({ description: 'The plugin id (like "acme-note") from list_plugins.' }),
  name: z.string().regex(/^[a-z][a-zA-Z0-9]{0,31}$/).meta({ description: 'The backend name from that plugin\'s endpoints.' }),
  body: z.record(z.string(), z.unknown()).meta({ description: 'The JSON object you fetched from the saved address. This tool does not fetch it, and it has no URL field.' }),
}).strict()

export type CheckPluginEndpointInput = z.infer<typeof checkPluginEndpointInput>

export const checkPluginEndpoint = defineOperation<CheckPluginEndpointInput>()({
  name: 'check_plugin_endpoint',
  effect: 'read',
  demo: 'allow',
  input: checkPluginEndpointInput,
  right: { kind: 'ladder', action: 'plugin.configure' },
  // The check writes nothing. The field is the registry's label for this read.
  audit: { action: 'plugin.endpoint_checked', targetType: 'plugin' },
  execute: (ctx: ServiceCtx, _principal: Principal, input: CheckPluginEndpointInput) => checkPluginEndpointReply(ctx, input.plugin_id, input.name, input.body),
})
