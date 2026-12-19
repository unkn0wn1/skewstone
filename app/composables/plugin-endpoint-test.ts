import { checkEndpointReply, endpointRequestUrl, type PluginEndpoint } from '../../shared/plugins/endpoint'

/** Fetch the saved address in this browser and check the reply. The server is not asked to call it. */
export async function testPluginEndpoint(input: { address: string; endpoint: PluginEndpoint | undefined; primaryDomain: string | null }): Promise<string> {
  if (!input.endpoint) return 'This plugin has no backend by that name.'
  const built = endpointRequestUrl(input.address, input.endpoint, input.primaryDomain)
  if (!built.ok) return built.message
  try {
    const response = await fetch(built.value.url, { method: 'GET', credentials: 'omit', redirect: 'manual', cache: 'no-store' })
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      return 'The address redirected. A published page only calls the saved origin.'
    }
    if (response.status < 200 || response.status >= 300) return 'The address did not reply with success.'
    const text = await response.text()
    if (text.length > 8192) return 'The reply is too large.'
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return 'The reply was not JSON.'
    }
    const checked = checkEndpointReply(input.endpoint, body)
    if (checked.ok) return 'The reply matches the contract.'
    return checked.issues.map((issue) => issue.message).join(' ')
  } catch {
    if (built.value.sameOrigin) return 'The browser blocked the read. A visitor on this site may still be able to call a path on this site. The builder does not call it for you.'
    return 'The browser blocked the read. The builder does not call this address for you.'
  }
}
