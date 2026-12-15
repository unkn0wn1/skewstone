import { api } from './api'

export async function readAiAvailable(): Promise<boolean> {
  try {
    return (await api<{ available: boolean }>('/ai/status')).available
  } catch {
    return false
  }
}
