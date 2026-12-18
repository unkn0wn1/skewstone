// Apply the endpoint address rules to a settings document. Permission stays in policy.
import type { FieldIssue } from '../../../shared/issues'
import { endpointFieldsOf, endpointOrigins, parseEndpointAddress } from '../../../shared/plugins/endpoint'
import type { PluginManifest } from '../../../shared/plugins/manifest'
import type { ActingAs } from '../context'
import { AppError, forbidden } from '../errors'
import { decideEndpointOrigin } from '../policy/plugin-endpoint'

export type EndpointSave =
  | { doc: Record<string, unknown>; origins: string[] }
  | { status: 'needs_origin_confirm'; origins: string[] }

function addressIssues(manifest: PluginManifest, doc: Record<string, unknown>): FieldIssue[] {
  const issues: FieldIssue[] = []
  for (const field of endpointFieldsOf(manifest.settings)) {
    const value = doc[field.key]
    if (value === undefined) continue
    if (typeof value !== 'string') {
      issues.push({ path: `settings.${field.key}`, message: 'An endpoint address is text.' })
      continue
    }
    const parsed = parseEndpointAddress(value)
    if (!parsed.ok) issues.push({ path: `settings.${field.key}`, message: parsed.message })
  }
  return issues
}

function withoutEmpty(manifest: PluginManifest, doc: Record<string, unknown>): Record<string, unknown> {
  const next = { ...doc }
  for (const field of endpointFieldsOf(manifest.settings)) {
    if (next[field.key] === '') delete next[field.key]
  }
  return next
}

/** Validate addresses and decide whether a new origin may be stored. Throws when the save must store nothing. */
export function reviewEndpointSave(input: {
  manifest: PluginManifest
  previous: Record<string, unknown>
  next: Record<string, unknown>
  siteOrigin: string | null
  actor: ActingAs
  confirmsOrigins: boolean
  confirmOrigins: boolean
}): EndpointSave {
  const issues = addressIssues(input.manifest, input.next)
  if (issues.length) throw new AppError('validation_failed', issues[0]?.message ?? 'These settings were rejected.', issues)
  const doc = withoutEmpty(input.manifest, input.next)
  const declared = new Set(input.manifest.csp?.connect ?? [])
  const previous = new Set(endpointOrigins(input.manifest.settings, input.previous, input.siteOrigin))
  const origins = endpointOrigins(input.manifest.settings, doc, input.siteOrigin).filter((origin) => !previous.has(origin) && !declared.has(origin))
  const decision = decideEndpointOrigin(input.actor, origins.length > 0, input.confirmsOrigins, input.confirmOrigins)
  if (decision === 'refuse') throw forbidden('An owner has to save this address.')
  if (decision === 'needs_confirm') return { status: 'needs_origin_confirm', origins }
  return { doc, origins }
}
