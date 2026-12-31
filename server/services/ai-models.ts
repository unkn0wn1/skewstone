// Live xAI and Google Gemini model lists for the Settings picker. Failures fall back to curated lists. Never logs keys.
import { eq } from 'drizzle-orm'
import {
  CURATED_GEMINI_MODELS,
  CURATED_XAI_MODELS,
  isGeminiChatModelId,
  selectChatModels,
  selectGeminiModels,
  stripGeminiModelPrefix,
  type AiProvider,
} from '../../shared/ai-models'
import { readSettings, type SiteSettings } from '../../shared/settings'
import { sites } from '../db/schema'
import { PROVIDER_BASE_URLS } from './ai-provider'
import { getSecret, secretKeyFromEnv, sha256 } from './auth'
import type { ServiceCtx } from './context'
import { isXaiOauthConnected, xaiOauthAccessToken } from './xai-oauth'

const XAI_MODELS_URL = 'https://api.x.ai/v1/models'
const GEMINI_MODELS_URL = `${PROVIDER_BASE_URLS.gemini}/models`
const CACHE_MS = 60_000

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

export interface XaiModelList {
  source: 'live' | 'curated'
  models: { id: string }[]
}

export type AiModelList = XaiModelList

interface CacheEntry {
  at: number
  ids: string[]
}

const cache = new Map<string, CacheEntry>()

export function clearXaiModelCache() {
  cache.clear()
}

export function clearAiModelCache() {
  cache.clear()
}

function asModels(ids: string[]): { id: string }[] {
  return ids.map((id) => ({ id }))
}

function curatedXai(current: string): XaiModelList {
  return { source: 'curated', models: asModels(selectChatModels(CURATED_XAI_MODELS, current)) }
}

function curatedGemini(current: string | null): AiModelList {
  return { source: 'curated', models: asModels(selectGeminiModels(CURATED_GEMINI_MODELS, current)) }
}

function idsFromBody(body: unknown): string[] | null {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { data?: unknown }).data)) return null
  const ids: string[] = []
  for (const row of (body as { data: unknown[] }).data) {
    if (!row || typeof row !== 'object') continue
    const id = (row as { id?: unknown }).id
    if (typeof id === 'string' && id.trim()) ids.push(id.trim())
  }
  return ids
}

function geminiIdsFromBody(body: unknown): string[] | null {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { models?: unknown }).models)) return null
  const ids: string[] = []
  for (const row of (body as { models: unknown[] }).models) {
    if (!row || typeof row !== 'object') continue
    const item = row as { name?: unknown; supportedGenerationMethods?: unknown }
    if (typeof item.name !== 'string') continue
    const methods = Array.isArray(item.supportedGenerationMethods) ? item.supportedGenerationMethods : []
    if (!methods.includes('generateContent')) continue
    const clean = stripGeminiModelPrefix(item.name)
    if (isGeminiChatModelId(clean)) ids.push(clean)
  }
  return ids
}

function storedApiKey(ctx: ServiceCtx): string | null {
  try {
    const stored = getSecret(ctx, secretKeyFromEnv(process.env.SITEBUILDER_SECRET_KEY), 'ai_api_key')
    return stored?.trim() || null
  } catch {
    return null
  }
}

/** xAI OAuth when that is how this site signs in, otherwise the stored API key. Throws become "no credential". */
async function xaiBearer(ctx: ServiceCtx, provider: SiteSettings['ai']['provider']): Promise<string | null> {
  try {
    if (provider === 'xai' && isXaiOauthConnected(ctx)) {
      const token = (await xaiOauthAccessToken(ctx)).trim()
      return token || null
    }
    return storedApiKey(ctx)
  } catch {
    return null
  }
}

export async function listXaiModels(ctx: ServiceCtx, opts: { fetch?: FetchFn; now?: number } = {}): Promise<XaiModelList> {
  const site = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()
  const ai = readSettings(site?.settings).ai
  const bearer = await xaiBearer(ctx, ai.provider)
  if (!bearer) return curatedXai(ai.model)

  const now = opts.now ?? Date.now()
  const key = `xai:${ctx.siteId}:${sha256(bearer).slice(0, 12)}`
  const hit = cache.get(key)
  if (hit && now - hit.at < CACHE_MS) return { source: 'live', models: asModels(selectChatModels(hit.ids, ai.model)) }

  try {
    const fetchImpl = opts.fetch ?? fetch
    const res = await fetchImpl(XAI_MODELS_URL, {
      headers: { authorization: `Bearer ${bearer}`, accept: 'application/json' },
      signal: AbortSignal.timeout(4_000),
    })
    if (!res.ok) return curatedXai(ai.model)
    const ids = idsFromBody(await res.json())
    if (!ids) return curatedXai(ai.model)
    const filtered = selectChatModels(ids)
    cache.set(key, { at: now, ids: filtered })
    return { source: 'live', models: asModels(selectChatModels(filtered, ai.model)) }
  } catch {
    return curatedXai(ai.model)
  }
}

export async function listGeminiModels(
  ctx: ServiceCtx,
  opts: { fetch?: FetchFn; now?: number; baseUrl?: string } = {},
): Promise<AiModelList> {
  const site = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()
  const ai = readSettings(site?.settings).ai
  const current = ai.provider === 'gemini' ? ai.model : null
  const apiKey = storedApiKey(ctx)
  if (!apiKey) return curatedGemini(current)

  const now = opts.now ?? Date.now()
  const key = `gemini:${ctx.siteId}:${sha256(apiKey).slice(0, 12)}`
  const hit = cache.get(key)
  if (hit && now - hit.at < CACHE_MS) {
    return { source: 'live', models: asModels(selectGeminiModels([...CURATED_GEMINI_MODELS, ...hit.ids], current)) }
  }

  try {
    const fetchImpl = opts.fetch ?? fetch
    const url = opts.baseUrl ? `${opts.baseUrl.replace(/\/+$/, '')}/models` : GEMINI_MODELS_URL
    const res = await fetchImpl(url, {
      redirect: 'error',
      headers: { 'x-goog-api-key': apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(4_000),
    })
    if (!res.ok) return curatedGemini(current)
    const ids = geminiIdsFromBody(await res.json())
    if (!ids) return curatedGemini(current)
    const merged = selectGeminiModels([...CURATED_GEMINI_MODELS, ...ids])
    cache.set(key, { at: now, ids: merged })
    return { source: 'live', models: asModels(selectGeminiModels(merged, current)) }
  } catch {
    return curatedGemini(current)
  }
}

export async function listAiModels(
  ctx: ServiceCtx,
  opts: { provider?: AiProvider; fetch?: FetchFn; now?: number } = {},
): Promise<AiModelList> {
  const site = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()
  const target = opts.provider ?? readSettings(site?.settings).ai.provider
  if (target === 'gemini') return listGeminiModels(ctx, opts)
  return listXaiModels(ctx, opts)
}
