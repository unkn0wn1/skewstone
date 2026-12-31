// Cost estimates for caps, not invoices. Amounts are in pence per million tokens.
// costMicros on a session is millionths of a pound (1 pence = 10_000 micros).
// See docs/12-ai-harness.md (limits) and docs/07-ai-agent.md#model-and-cost.

export const PENCE_TO_MICROS = 10_000

/** Conservative defaults used when a model is not in the book. */
export const DEFAULT_PRICE = { inPencePerMillion: 100, outPencePerMillion: 400 }

const BOOK: Record<string, { inPencePerMillion: number; outPencePerMillion: number }> = {
  // $2 in / $6 out per 1M, at 80 pence per US dollar (the same rate as the gpt-4o row: 200 pence is $2.50).
  'grok-4.7': { inPencePerMillion: 160, outPencePerMillion: 480 },
  'grok-4.6': { inPencePerMillion: 160, outPencePerMillion: 480 },
  'grok-4.5': { inPencePerMillion: 160, outPencePerMillion: 480 },
  'grok-4.3': { inPencePerMillion: 160, outPencePerMillion: 480 },
  'grok-4.20-0309-reasoning': { inPencePerMillion: 160, outPencePerMillion: 480 },
  'grok-4.20-0309-non-reasoning': { inPencePerMillion: 160, outPencePerMillion: 480 },
  'grok-build-0.1': { inPencePerMillion: 160, outPencePerMillion: 480 },
  'grok-4': { inPencePerMillion: 80, outPencePerMillion: 400 },
  'grok-3': { inPencePerMillion: 80, outPencePerMillion: 400 },
  'grok-2': { inPencePerMillion: 40, outPencePerMillion: 200 },
  'gpt-4o': { inPencePerMillion: 200, outPencePerMillion: 800 },
  'gpt-4.1': { inPencePerMillion: 160, outPencePerMillion: 640 },
  'gpt-4o-mini': { inPencePerMillion: 12, outPencePerMillion: 48 },
  'claude-sonnet-4-5': { inPencePerMillion: 240, outPencePerMillion: 1200 },
  'claude-3-5-sonnet': { inPencePerMillion: 240, outPencePerMillion: 1200 },
  // Google Gemini models (estimates in pence per 1M tokens at ~80p/$).
  'gemini-helium': { inPencePerMillion: 160, outPencePerMillion: 960 },
  'gemini-4-hydrogen': { inPencePerMillion: 100, outPencePerMillion: 800 },
  'gemini-4-neon': { inPencePerMillion: 160, outPencePerMillion: 960 },
  'gemini-4-carbon': { inPencePerMillion: 40, outPencePerMillion: 240 },
  'gemini-3.8-flash': { inPencePerMillion: 40, outPencePerMillion: 240 },
  'gemini-3.6-flash': { inPencePerMillion: 40, outPencePerMillion: 240 },
  'gemini-3.5-flash-lite': { inPencePerMillion: 20, outPencePerMillion: 120 },
  'gemini-3.1-flash-lite': { inPencePerMillion: 20, outPencePerMillion: 120 },
  'gemini-2.5-flash-lite': { inPencePerMillion: 8, outPencePerMillion: 32 },
}

export function priceFor(model: string): { inPencePerMillion: number; outPencePerMillion: number } {
  return BOOK[model] ?? DEFAULT_PRICE
}

/** Convert a model's token usage into millionths of a pound, rounding up. */
export function costMicrosFor(model: string, tokensIn: number, tokensOut: number): number {
  if (tokensIn <= 0 && tokensOut <= 0) return 0
  const price = priceFor(model)
  const penceTimes100 = tokensIn * price.inPencePerMillion + tokensOut * price.outPencePerMillion
  return Math.max(1, Math.ceil(penceTimes100 / 100))
}

export function penceToMicros(pence: number): number {
  return pence * PENCE_TO_MICROS
}

export function microsToPence(micros: number): number {
  return micros / PENCE_TO_MICROS
}

/** Pence to pounds, e.g. 2000 -> 20. */
export function penceToPounds(pence: number): number {
  return Math.round(pence) / 100
}

/** Pounds to whole pence, e.g. 20.5 -> 2050. */
export function poundsToPence(pounds: number): number {
  if (!Number.isFinite(pounds) || pounds < 0) return 0
  return Math.round(pounds * 100)
}
