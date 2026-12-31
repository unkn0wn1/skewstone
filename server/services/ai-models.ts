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
import { validateGeminiBaseUrl } from './ai-gemini'
import { getSecret, secretKeyFromEnv, sha256 } from './auth'
import type { ServiceCtx } from './context'
import { isXaiOauthConnected, xaiOauthAccessToken } from './xai-oauth'

const XAI_MODELS_URL = 'https://api.x.ai/v1/models'
const CACHE_MS = 60_000
const GEMINI_MAX_PAGES = 5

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

function curatedGemini(): AiModelList {
  return { source: 'curated', models: asModels(selectGeminiModels(CURATED_GEMINI_MODELS)) }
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

function geminiPageFromBody(body: unknown): { ids: string[]; nextPageToken: string | null } | null {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { models?: unknown }).models)) return null
  const obj = body as { models: unknown[]; nextPageToken?: unknown }
  const ids: string[] = []
  for (const row of obj.models) {
    if (!row || typeof row !== 'object') continue
    const item = row as { name?: unknown; supportedGenerationMethods?: unknown }
    if (typeof item.name !== 'string') continue
    const methods = Array.isArray(item.supportedGenerationMethods) ? item.supportedGenerationMethods : []
    if (!methods.includes('generateContent')) continue
    const clean = stripGeminiModelPrefix(item.name)
    if (isGeminiChatModelId(clean)) ids.push(clean)
  }
  const nextPageToken = typeof obj.nextPageToken === 'string' && obj.nextPageToken.trim() ? obj.nextPageToken.trim() : null
  return { ids, nextPageToken }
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
  const key = `xai:${ctx.siteId}:${sha256(bearer)}`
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

async function fetchGeminiPages(baseUrl: string, apiKey: string, fetchImpl: FetchFn): Promise<string[] | null> {
  const collected: string[] = []
  let pageToken: string | null = null
  for (let page = 0; page < GEMINI_MAX_PAGES; page++) {
    const url = pageToken
      ? `${baseUrl}/models?pageToken=${encodeURIComponent(pageToken)}`
      : `${baseUrl}/models`
    const res = await fetchImpl(url, {
      redirect: 'error',
      headers: { 'x-goog-api-key': apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(4_000),
    })
    if (!res.ok) return null
    const parsed = geminiPageFromBody(await res.json())
    if (!parsed) return null
    collected.push(...parsed.ids)
    if (!parsed.nextPageToken) break
    pageToken = parsed.nextPageToken
  }
  return collected
}

export async function listGeminiModels(
  ctx: ServiceCtx,
  opts: { fetch?: FetchFn; now?: number; baseUrl?: string } = {},
): Promise<AiModelList> {
  // Pin host/scheme before any cache lookup or network call (throws ProviderError with 0 fetches on SSRF/bad baseUrl).
  const baseUrl = validateGeminiBaseUrl(opts.baseUrl)
  const apiKey = storedApiKey(ctx)
  if (!apiKey) return curatedGemini()

  const now = opts.now ?? Date.now()
  const key = `gemini:${ctx.siteId}:${sha256(`${apiKey}\0${baseUrl}`)}`
  const hit = cache.get(key)
  if (hit && now - hit.at < CACHE_MS) {
    return { source: 'live', models: asModels(selectGeminiModels([...CURATED_GEMINI_MODELS, ...hit.ids])) }
  }

  try {
    const ids = await fetchGeminiPages(baseUrl, apiKey, opts.fetch ?? fetch)
    if (!ids) return curatedGemini()
    const merged = selectGeminiModels([...CURATED_GEMINI_MODELS, ...ids])
    cache.set(key, { at: now, ids: merged })
    return { source: 'live', models: asModels(merged) }
  } catch {
    return curatedGemini()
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
