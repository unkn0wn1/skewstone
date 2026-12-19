import { defineEventHandler, setResponseStatus } from 'h3'
import { metadataRoutes } from '../services/oauth/http'

export default defineEventHandler((event) => {
  const path = event.path.split('?')[0] ?? ''
  if (!path.startsWith('/.well-known/oauth-')) return
  const body = metadataRoutes(event)
  if (body !== null) return body
  setResponseStatus(event, 404)
  return { error: 'not_found', error_description: 'That metadata document is not available.' }
})
