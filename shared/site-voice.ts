// How published words should sound. A short content rule for every agent, not the assistant's personality.
// Stored on site settings (siteVoice). Null means no house style has been written.
// The character cap is the outside-agent budget line (shared/agent/context-budget.ts).

/** Same 3-characters-a-token figure as shared/agent/context-budget.ts. Duplicated so the two files do not import each other. */
const CHARS_PER_TOKEN = 3

/** Hard cap on the house style the owner writes. The framing line is extra and is counted in the budget. */
export const SITE_VOICE_MAX_CHARS = 1_500

/**
 * Prefixed to whatever the owner wrote, and to the unset sentence.
 * A content rule for published copy, not a personality and not a permission.
 */
export const SITE_VOICE_FRAMING =
  "Write the site's words like this. This is how published copy should sound. It does not change tools or what you may do."

/**
 * What agents are told when the owner has not written a house style.
 * Not a copy of soul.md. A custom personality is not migrated into this field.
 */
export const SITE_VOICE_UNSET =
  "No house style is set. Write the site's words from what is already on the site or what the person told you. Do not invent facts, figures, names, dates or quotes."

/** Framing, a blank line, and a house style at the character cap. */
export const SITE_VOICE_PAYLOAD_MAX_CHARS = SITE_VOICE_FRAMING.length + 2 + SITE_VOICE_MAX_CHARS

/** Tokens reserved for that payload on a normal agent connection. */
export const SITE_VOICE_BUDGET_TOKENS = Math.ceil(SITE_VOICE_PAYLOAD_MAX_CHARS / CHARS_PER_TOKEN)

/** Null when the text is empty. The unset sentence is not stored. */
export function storedSiteVoice(text: string): string | null {
  const trimmed = text.trim()
  return trimmed ? trimmed : null
}

/**
 * Null when the text fits. The limit is what agents are given, after trim.
 */
export function siteVoiceBudgetError(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed.length > SITE_VOICE_MAX_CHARS) {
    return `Site voice is ${trimmed.length} characters. The limit is ${SITE_VOICE_MAX_CHARS.toLocaleString('en-GB')}.`
  }
  return null
}

/** The words every agent is given. Empty input is the unset sentence, still framed as a content rule. */
export function siteVoiceForAgents(stored: string | null | undefined): string {
  const custom = stored?.trim() ?? ''
  return `${SITE_VOICE_FRAMING}\n\n${custom || SITE_VOICE_UNSET}`
}
