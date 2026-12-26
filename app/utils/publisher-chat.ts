export type PublisherAssistantState =
  | 'ready'
  | 'thinking'
  | 'working'
  | 'checking'
  | 'needs_you'
  | 'done'
  | 'stopped'
  | 'limit'
  | 'monthly'
  | 'unavailable'
  | 'off'

export interface PublisherAssistantStatus {
  enabled: boolean
  available: boolean
  reason: string
  message: string | null
}

export interface PublisherNeedsYou {
  tool: string
  result: Record<string, unknown>
}

export interface PublisherChatLine {
  id: string
  kind: 'user' | 'assistant' | 'tool' | 'system'
  text: string
  tool?: string
  done?: boolean
  ok?: boolean
}

export const PAGE_MUTATING_TOOLS = new Set(['set_meta', 'set_seo', 'publish'])

export function formatToolLabel(tool: string): string {
  const words = tool.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function extractOpIds(result: unknown): string[] {
  if (!result || typeof result !== 'object') return []
  const raw = (result as { opIds?: unknown }).opIds
  if (!Array.isArray(raw)) return []
  return raw.filter((id): id is string => typeof id === 'string' && id.length > 0)
}

export function parseSseChunk(chunk: string): { event: string; data: Record<string, unknown> } | null {
  const event = chunk.match(/^event: (\w+)/m)?.[1]
  const dataLine = chunk
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('')
  if (!event || !dataLine) return null
  try {
    return { event, data: JSON.parse(dataLine) as Record<string, unknown> }
  } catch {
    return null
  }
}

export function mapFinishReason(reason: string): PublisherAssistantState {
  if (reason === 'limit' || reason === 'monthly' || reason === 'stopped' || reason === 'unavailable') return reason
  return 'done'
}

export function isStreamingState(state: PublisherAssistantState): boolean {
  return state === 'thinking' || state === 'working' || state === 'checking'
}
