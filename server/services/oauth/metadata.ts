import type Database from 'better-sqlite3'
import { OAuthMetadataSchema, OAuthProtectedResourceMetadataSchema } from '@modelcontextprotocol/sdk/shared/auth.js'
import { issuerOrigin } from './issuer'
import { mcpResources, resourceMatch } from './resource'

export function authorizationServerMetadata(origin: string) {
  const doc = {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    scopes_supported: ['read', 'draft'],
  }
  const parsed = OAuthMetadataSchema.parse(doc)
  return { ...parsed, authorization_response_iss_parameter_supported: true }
}

export function protectedResourceMetadata(install: Database.Database, path: string) {
  const origin = issuerOrigin()
  if (!origin) return null
  const resource = path === '/agent/mcp' ? `${origin}/agent/mcp` : `${origin}${path}`
  const match = resourceMatch(install, resource)
  if (!match) return null
  return OAuthProtectedResourceMetadataSchema.parse({
    resource: match.resource,
    authorization_servers: [origin],
    scopes_supported: ['read', 'draft'],
    bearer_methods_supported: ['header'],
    resource_name: match.name,
  })
}

export function metadataOrigin(): string | null {
  return issuerOrigin()
}
