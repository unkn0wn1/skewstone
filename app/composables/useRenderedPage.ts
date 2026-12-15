import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface RenderedPageResult {
  html: string
  meta: Record<string, unknown>
}

export function useRenderedPage() {
  const error = ref('')

  async function render(endpoint: string, body: unknown): Promise<RenderedPageResult | null> {
    try {
      const { html, ...meta } = await api<{ html: string } & Record<string, unknown>>(endpoint, { method: 'POST', body })
      error.value = ''
      return { html, meta }
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'The preview could not be updated.'
      return null
    }
  }

  return { error, render }
}
