// Every budget number lives here. Docs name the constant and point at this file.
// They do not copy the number. Tests import the constant.
//
// A stylesheet we ship is capped at its measured UTF-8 size plus 10 percent, rounded up
// (sheetHeadroom). The const next to the cap is that measured size, from the day the cap
// was last raised. A smaller edit leaves it alone. Author allowances that are already a
// round size, and the visitor budgets (compressed page weight, Lighthouse, paint and
// layout timings), are not raised by this rule.

/** Cap for a stylesheet we ship: measured UTF-8 bytes plus 10 percent, rounded up. */
export function sheetHeadroom(measuredBytes: number): number {
  return Math.ceil(measuredBytes * 1.1)
}

// --- Visitor budgets. Lighthouse CI reads the score. The sample measure reads the byte caps. ---

/** Lighthouse performance category, mobile, as a 0–1 score. */
export const LIGHTHOUSE_PERFORMANCE_MIN = 0.95
/** Largest Contentful Paint, milliseconds. */
export const LCP_MAX_MS = 2_500
/** Cumulative Layout Shift. */
export const CLS_MAX = 0.05
/** Total Blocking Time, milliseconds. */
export const TBT_MAX_MS = 100
/** HTML for one published page, gzip bytes. */
export const HTML_GZIP_MAX_BYTES = 50 * 1024
/** CSS for the whole published site, gzip bytes. */
export const CSS_GZIP_MAX_BYTES = 30 * 1024
/** JavaScript on a page with no interactive sections, gzip bytes. */
export const JS_STATIC_MAX_BYTES = 0
/** Our JavaScript on a page with interactive sections, gzip bytes. Third-party embeds are extra. */
export const JS_INTERACTIVE_GZIP_MAX_BYTES = 20 * 1024
/** Visitor search index written into one release. */
export const SEARCH_INDEX_MAX_BYTES = 512 * 1024
/** Body text kept for one page in that index. Title and description are separate and not capped here. */
export const SEARCH_PAGE_TEXT_MAX_BYTES = 4 * 1024
/** search.js gzip. It sits inside the interactive script allowance. */
export const SEARCH_JS_GZIP_MAX_BYTES = 8 * 1024
/** Hero image at 640 pixels wide, AVIF bytes. */
export const HERO_AVIF_640_MAX_BYTES = 120 * 1024

// --- CSS caps. STYLE_MAX_BYTES is the sum of the page-cap rows, not a second guess. ---

/** Ink at the top edge of the cover text block, as a percent. axe does not judge text on a photograph. */
export const COVER_SCRIM_MIN_INK_PCT = 55

/** Shell sheets when this cap was last set. */
const SHELL_CSS_BYTES = 29_943
export const SHELL_CSS_MAX_BYTES = sheetHeadroom(SHELL_CSS_BYTES)

/** Author `customCss`. A round allowance, not a measured sheet. */
export const SITE_CSS_MAX_BYTES = 131_072
/** CSS stored on one block. A round allowance, not a measured sheet. */
export const SECTION_CSS_MAX_BYTES = 32_768

/** Shared primitives when this cap was last set. Inside the block allowance. */
const PRIMITIVES_CSS_BYTES = 1_203
export const PRIMITIVES_CSS_MAX_BYTES = sheetHeadroom(PRIMITIVES_CSS_BYTES)
/** Card layouts when this cap was last set. Inside the block allowance. */
const CARD_LAYOUT_CSS_BYTES = 1_204
export const CARD_LAYOUT_CSS_MAX_BYTES = sheetHeadroom(CARD_LAYOUT_CSS_BYTES)
/** Dark-section sheet when this cap was last set. Same size for every brand. Inside the block allowance. */
const DARK_SECTION_CSS_BYTES = 252
export const DARK_SECTION_CSS_MAX_BYTES = sheetHeadroom(DARK_SECTION_CSS_BYTES)
/** Stats layouts when this cap was last set. Inside the block allowance. */
const STATS_LAYOUT_CSS_BYTES = 919
export const STATS_LAYOUT_CSS_MAX_BYTES = sheetHeadroom(STATS_LAYOUT_CSS_BYTES)
/** Team sheet when this cap was last set. Inside the block allowance. */
const TEAM_CSS_BYTES = 845
export const TEAM_CSS_MAX_BYTES = sheetHeadroom(TEAM_CSS_BYTES)
/** Testimonials sheet when this cap was last set. Inside the block allowance. */
const TESTIMONIALS_CSS_BYTES = 783
export const TESTIMONIALS_CSS_MAX_BYTES = sheetHeadroom(TESTIMONIALS_CSS_BYTES)
/** Timeline sheet when this cap was last set. Inside the block allowance. */
const TIMELINE_CSS_BYTES = 1_073
export const TIMELINE_CSS_MAX_BYTES = sheetHeadroom(TIMELINE_CSS_BYTES)
/** Call-to-action layouts when this cap was last set. Inside the block allowance. */
const CTA_LAYOUT_CSS_BYTES = 1_285
export const CTA_LAYOUT_CSS_MAX_BYTES = sheetHeadroom(CTA_LAYOUT_CSS_BYTES)
/** Gallery layouts when this cap was last set. Inside the block allowance. */
const GALLERY_LAYOUT_CSS_BYTES = 323
export const GALLERY_LAYOUT_CSS_MAX_BYTES = sheetHeadroom(GALLERY_LAYOUT_CSS_BYTES)
/** Text-and-image styles when this cap was last set. Inside the block allowance. */
const TEXT_IMAGE_STYLE_CSS_BYTES = 1_203
export const TEXT_IMAGE_STYLE_CSS_MAX_BYTES = sheetHeadroom(TEXT_IMAGE_STYLE_CSS_BYTES)
/** FAQ columns when this cap was last set. Inside the block allowance. */
const FAQ_COLUMNS_CSS_BYTES = 248
export const FAQ_COLUMNS_CSS_MAX_BYTES = sheetHeadroom(FAQ_COLUMNS_CSS_BYTES)
/** Pricing sheet when this cap was last set. Inside the block allowance. */
const PRICING_CSS_BYTES = 1_306
export const PRICING_CSS_MAX_BYTES = sheetHeadroom(PRICING_CSS_BYTES)
/** Columns sheet when this cap was last set. Inside the block allowance. */
const COLUMNS_CSS_BYTES = 876
export const COLUMNS_CSS_MAX_BYTES = sheetHeadroom(COLUMNS_CSS_BYTES)
/** Cover-hero copy when this cap was last set. Inside the block allowance. */
const HERO_COVER_CSS_BYTES = 452
export const HERO_COVER_CSS_MAX_BYTES = sheetHeadroom(HERO_COVER_CSS_BYTES)
/** Cover-hero options when this cap was last set. Inside the block allowance. */
const HERO_OPTIONS_CSS_BYTES = 5_354
export const HERO_OPTIONS_CSS_MAX_BYTES = sheetHeadroom(HERO_OPTIONS_CSS_BYTES)
/** Search section sheet when this cap was last set. Inside the block allowance. */
const SEARCH_CSS_BYTES = 547
export const SEARCH_CSS_MAX_BYTES = sheetHeadroom(SEARCH_CSS_BYTES)

/** Every optional block sheet on one page, together. A round allowance. The sheet caps above sit inside it and are not added again. */
export const BLOCK_CSS_MAX_BYTES = 131_072

/** Plugin CSS emitted for one page. A round allowance. */
export const PLUGIN_CSS_PAGE_MAX_BYTES = 32_768
/** One plugin CSS file. The same number as the page reserve, so a sheet that passes the archive still fits when the page is drawn. */
export const PLUGIN_CSS_MAX_BYTES = PLUGIN_CSS_PAGE_MAX_BYTES

/** Site CSS for one section type. A round allowance. */
export const COMPONENT_CSS_MAX_BYTES = 16_384
/** Per-type site CSS one page may carry. A round allowance. */
export const COMPONENT_CSS_PAGE_MAX_BYTES = 32_768
/** Liquid Glass step-aside and tint rules for one page. A round allowance. */
export const GLASS_CSS_PAGE_MAX_BYTES = 2_048

/** Largest built-in theme layer after the sanitiser, when this cap was last set. */
const THEME_LAYER_CSS_BYTES = 4_043
export const THEME_LAYER_CSS_MAX_BYTES = sheetHeadroom(THEME_LAYER_CSS_BYTES)
/** Consent banner, both logo-pill rules, and the largest font rewrite, when this cap was last set. */
const CHROME_CSS_BYTES = 2_362
export const CHROME_CSS_MAX_BYTES = sheetHeadroom(CHROME_CSS_BYTES)
/** Twenty-six longest focal rules, when this cap was last set. */
const FOCAL_CSS_BYTES = 1_016
export const FOCAL_CSS_MAX_BYTES = sheetHeadroom(FOCAL_CSS_BYTES)
/** Longest brand-shape rewrite of the theme sheet, when this cap was last set. */
const SHAPE_CSS_BYTES = 237
export const SHAPE_CSS_MAX_BYTES = sheetHeadroom(SHAPE_CSS_BYTES)

export const STYLE_MAX_BYTES = SHELL_CSS_MAX_BYTES + SITE_CSS_MAX_BYTES + SECTION_CSS_MAX_BYTES + BLOCK_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + GLASS_CSS_PAGE_MAX_BYTES + THEME_LAYER_CSS_MAX_BYTES + CHROME_CSS_MAX_BYTES + FOCAL_CSS_MAX_BYTES + SHAPE_CSS_MAX_BYTES

/** Rules in one custom stylesheet. */
export const MAX_RULES = 1_000
/** Characters in one data URL inside custom CSS. */
export const DATA_URL_MAX_CHARS = 4_096

// --- Fonts ---

/** Families before the first page warns. Each family is two files, regular and bold. */
export const HOSTED_FONT_MAX = 2
/** Families the brand schema accepts. One more is refused. */
export const HOSTED_FONT_LIMIT = 3

// --- Kit replies ---

/**
 * JSON bytes of `list_site_kits`. Set when Riverside's summary carries Haven's fonts and shape
 * and Lumenvale's summary carries Ledger's.
 */
export const LIST_SITE_KITS_MAX_BYTES = 4_211
/**
 * JSON bytes of one `get_site_kit` part. Pictures are a manifest, not file bytes.
 * 16 KB does not fit Riverside's create_pages bodies. This still rejects a reply that carries the files.
 */
export const GET_SITE_KIT_MAX_BYTES = 20 * 1024
/** Pages in one `create_pages` batch from a kit. */
export const KIT_PAGE_BATCH = 12

// --- Agent context. The per-item lines add up to AGENT_LOAD_BUDGET_TOKENS. ---

/** Smallest model context we design for. */
export const MIN_CONTEXT_TOKENS = 256_000
/** Everything a normal connection loads. */
export const AGENT_LOAD_BUDGET_TOKENS = 128_000
/**
 * Characters per token. English prose is about 4 characters a token, JSON schemas and ids nearer 3,
 * so 3 never undercounts tokens.
 */
export const CHARS_PER_TOKEN = 3

/** Per-item budgets in tokens. They add up to AGENT_LOAD_BUDGET_TOKENS. */
export const AGENT_BUDGET_TOKENS = {
  /** MCP initialize instructions. Also capped for strict clients by SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS. */
  serverInstructions: 2_000,
  /** Default tools/list: the core discovery set plus load_tools and call_tool. */
  defaultToolList: 8_000,
  /** One load_tools reply: at most 8 tool schemas, plus a margin. */
  workingSet: 18_000,
  /** Every guide and recipe, including the server instructions again. */
  guides: 18_108,
  /** get_site for one token, including its rules. */
  rules: 10_000,
  /** Ready-made behaviours. Not built. Reserved so the next feature does not take another line's cap. */
  behaviours: 8_000,
  /** Site voice at the validator's cap, including the framing line. */
  siteVoice: 541,
  /** Unallocated, so one item can grow without taking from the others. */
  headroom: 63_351,
} as const

/** Same number as AGENT_BUDGET_TOKENS.defaultToolList. Not a second copy. */
export const DEFAULT_TOOL_LIST_TOKENS = AGENT_BUDGET_TOKENS.defaultToolList

/** Soft target for list_ops JSON. A tool result, not part of the static load. */
export const LIST_OPS_TOKENS = 6_220

/** Claude Code cuts a tool description and the server instructions at this many characters. */
export const TOOL_DESCRIPTION_MAX_CHARS = 2048
/** The opening of the server instructions must stand alone within this many characters. */
export const SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS = 2048
/** The first line of a tool description, in bytes. Codex keeps about this much of a plugin-installed description. */
export const TOOL_SUMMARY_MAX_BYTES = 1000

/** Saved rules on one token, as compact JSON. */
export const AGENT_RULES_MAX_CHARS = 18_000

/** `sitebuilder://guide/design`. Adding a layout adds a name. It must not raise this. */
export const DESIGN_GUIDE_MAX_CHARS = 8_000

/** Characters of soul.md the built-in assistant sees. Not part of the outside-agent load. */
export const SOUL_CHAR_LIMIT = 39_000
/** Characters of the house style, before the framing line. */
export const SITE_VOICE_MAX_CHARS = 1_500

/** Cards in one Page list, including pins. Also the most pages a person can pick. */
export const PAGE_LIST_CARD_MAX = 24
/** Shown when the block does not set a limit. */
export const PAGE_LIST_DEFAULT_LIMIT = 6
/** Pins on one Page list. */
export const PAGE_LIST_PIN_MAX = 12
/** Items in one folder feed. */
export const PAGE_LIST_FEED_MAX = 20
/** Local hour for the nightly listing rebuild. */
export const PAGE_LIST_REBUILD_HOUR = 3
/** A schedule has to be at least this far ahead. "Now" is publish_page / unpublish_page. */
export const SCHEDULE_MIN_LEAD_MS = 60_000
/** A schedule cannot be more than about a year ahead. */
export const SCHEDULE_MAX_LEAD_MS = 366 * 24 * 60 * 60 * 1000
/** Pending publish and unpublish rows, per site. */
export const PENDING_SCHEDULES_PER_SITE = 200
/** Page is being published, or the token's publish budget is spent. */
export const SCHEDULE_DEFER_SHORT_MS = 30_000
/** Site is not active, or the token (or every token) is paused. */
export const SCHEDULE_DEFER_LONG_MS = 15 * 60_000
