// Shared read-only plugin contract metadata and origin grouping helper.
// Used by Settings -> Plugins and the Builder inspectors; imports nothing from server/ or app/.
import type { PluginEndpoint } from './endpoint'
import { CSP_DIRECTIVE_ORDER, directiveLabel } from './labels'
import type { PluginOrigin } from './manifest'

export interface PluginContractEndpoint extends PluginEndpoint {
  /** Saved URL for this endpoint setting, when configured on the site. */
  configuredUrl?: string | null
}

export interface PluginContractScript {
  path: string
  url: string
  size: number
}

export interface PluginContractSummary {
  pluginId: string
  pluginName: string
  pluginVersion: string
  endpoints: PluginContractEndpoint[]
  scripts: string[]
  scriptFiles: PluginContractScript[]
  origins: PluginOrigin[]
}

export interface GroupedPluginOrigins {
  directive: string
  label: string
  origins: string[]
}

export function groupOriginsByDirective(origins: readonly { directive: string; origin: string }[]): GroupedPluginOrigins[] {
  const groups = new Map<string, string[]>()
  for (const item of origins) {
    const list = groups.get(item.directive) ?? []
    if (!list.includes(item.origin)) list.push(item.origin)
    groups.set(item.directive, list)
  }
  const ordered: GroupedPluginOrigins[] = []
  for (const dir of CSP_DIRECTIVE_ORDER) {
    const list = groups.get(dir)
    if (list?.length) ordered.push({ directive: dir, label: directiveLabel(dir), origins: list })
  }
  for (const [dir, list] of groups.entries()) {
    if (!CSP_DIRECTIVE_ORDER.includes(dir as (typeof CSP_DIRECTIVE_ORDER)[number])) {
      ordered.push({ directive: dir, label: directiveLabel(dir), origins: list })
    }
  }
  return ordered
}
