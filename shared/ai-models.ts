// Model lists for AI providers. Settings, the picker and pricing all read from here.

export const DEFAULT_XAI_MODEL = 'grok-4.7'
export const DEFAULT_GEMINI_MODEL = 'gemini-helium'

/** The previous xAI default. A saved copy of this, on provider xai, is read as DEFAULT_XAI_MODEL. */
export const LEGACY_DEFAULT_MODELS = ['grok-4'] as const

export const PROVIDER_DEFAULT_MODELS = {
  xai: DEFAULT_XAI_MODEL,
  openai: 'gpt-4o',
  anthropic: 'claude-sonnet-4-5',
  gemini: DEFAULT_GEMINI_MODEL,
  custom: '',
} as const

export type AiProvider = keyof typeof PROVIDER_DEFAULT_MODELS

/** Used when the site has no xAI key, or the live list cannot be fetched. */
export const CURATED_XAI_MODELS = [
  'grok-4.7',
  'grok-4.6',
  'grok-4.5',
  'grok-4.3',
  'grok-4.20-0309-reasoning',
  'grok-4.20-0309-non-reasoning',
  'grok-build-0.1',
] as const

/** Curated Google Gemini chat models (verified 2026-12-30; deprecated 2.5 flash/pro/4-argon excluded). */
export const CURATED_GEMINI_MODELS = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash-lite',
] as const

const LEGACY = new Set<string>(LEGACY_DEFAULT_MODELS)
const CURATED_XAI = new Set<string>(CURATED_XAI_MODELS)
const CURATED_GEMINI = new Set<string>(CURATED_GEMINI_MODELS)

/** Image, video, voice and embedding ids are not chat models. Vision chat ids (no "image" in the name) stay. */
const NON_CHAT = /image|video|voice|audio|embed|tts|transcri|imagine/i
const GEMINI_NON_CHAT = /embedding|aqa|tts|imagen|veo|robotics|computer-use|-image|-live|transcribe/i

export function isLegacyDefaultModel(model: string): boolean {
  return LEGACY.has(model)
}

export function isChatModelId(id: string): boolean {
  return !NON_CHAT.test(id)
}

export function stripGeminiModelPrefix(id: string): string {
  return id.trim().replace(/^models\//, '')
}

export function isGeminiChatModelId(id: string): boolean {
  const clean = stripGeminiModelPrefix(id)
  return clean.startsWith('gemini-') && !GEMINI_NON_CHAT.test(clean)
}

/**
 * Saved non-legacy id wins. A legacy default, or a missing id, on xAI becomes the new default.
 * Any other provider keeps a non-empty saved id, otherwise that provider's default.
 */
export function resolveAiModel(provider: AiProvider, saved: string | null | undefined): string {
  const model = (saved ?? '').trim()
  if (provider === 'xai') {
    if (!model || isLegacyDefaultModel(model)) return DEFAULT_XAI_MODEL
    return model
  }
  if (model) return model
  return PROVIDER_DEFAULT_MODELS[provider]
}

/** Chat ids only. Curated ids keep their catalogue order, then the rest A to Z. The saved id is always last if it was missing. */
export function selectChatModels(ids: readonly string[], current?: string | null): string[] {
  const chat = [...new Set(ids.map((id) => id.trim()).filter((id) => id && isChatModelId(id)))]
  const curated = CURATED_XAI_MODELS.filter((id) => chat.includes(id))
  const rest = chat.filter((id) => !CURATED_XAI.has(id)).sort((a, b) => a.localeCompare(b))
  const out = [...curated, ...rest]
  const saved = current?.trim()
  if (saved && !out.includes(saved)) out.push(saved)
  return out
}

/** Gemini chat ids merged with curated order first, then remaining live ids A to Z. */
export function selectGeminiModels(ids: readonly string[], current?: string | null): string[] {
  const chat = [...new Set(ids.map(stripGeminiModelPrefix).filter((id) => id && isGeminiChatModelId(id)))]
  const curated = CURATED_GEMINI_MODELS.filter((id) => chat.includes(id))
  const rest = chat.filter((id) => !CURATED_GEMINI.has(id)).sort((a, b) => a.localeCompare(b))
  const out = [...curated, ...rest]
  const saved = current?.trim()
  if (saved && !out.includes(saved)) out.push(saved)
  return out
}

export function normaliseAiSettings<T extends { provider: AiProvider; model: string }>(ai: T): T {
  if (ai.provider === 'xai' && isLegacyDefaultModel(ai.model)) return { ...ai, model: DEFAULT_XAI_MODEL }
  return ai
}
