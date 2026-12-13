/** Byte caps for custom CSS. Checked as UTF-8, not JavaScript string length.
 *  STYLE_MAX_BYTES started at 65536. The extra 11206 (BLOCK_CSS_MAX_BYTES, 10240
 *  plus 512 for the contact details sheet, 243 for the divider and spacer sheet,
 *  160 for the prose quote sheet, and 51 for the logo-cloud link rule)
 *  is the inline block-sheet allowance for sheets such as the match thermometer, the gift picker,
 *  contact details, the divider and spacer, a button group, a rich-text quote, and a logo cloud.
 *  The button group sheet fits in the spare under the previous 10995. Those sheets are appended only on pages that use them.
 *  Do not derive the shell cap from STYLE_MAX_BYTES - SITE_CSS_MAX_BYTES -
 *  SECTION_CSS_MAX_BYTES, or the shell can grow into the block allowance.
 *  The original shell cap was 24576 (65536 - 32768 - 8192). Menu A deleted the
 *  boxed hamburger, the narrow mega panel and a duplicate see-through weight
 *  rule, and the eight shell sheets still measured 29751 bytes. The cap is that
 *  measurement: 24576 plus the 5175 byte overrun. STYLE_MAX_BYTES grew by the
 *  same 5175, to 80951. Plugin CSS then reserves another 8192
 *  (PLUGIN_CSS_PAGE_MAX_BYTES). A worst-case page is shell + block sheets +
 *  site CSS + one section + that plugin reserve, and that sum must stay within
 *  STYLE_MAX_BYTES. Do not fold the plugin reserve into the shell cap.
 *  Per-type site CSS (component_settings, 3 Dec 2026) reserves another 8192. */
export const SECTION_CSS_MAX_BYTES = 8192
export const SITE_CSS_MAX_BYTES = 32768
export const SHELL_CSS_MAX_BYTES = 29751
export const BLOCK_CSS_MAX_BYTES = 11206
export const PLUGIN_CSS_PAGE_MAX_BYTES = 8192
/** The site's CSS for one section type (component_settings), and what one page may carry of it in total. */
export const COMPONENT_CSS_MAX_BYTES = 4096
export const COMPONENT_CSS_PAGE_MAX_BYTES = 8192
/** Liquid Glass (ADR 0027): the step-aside rules, the plugin step-aside rules and one tint rule per hookable type
 *  (tests/glass.test.ts sums them). Emitted only on glass pages, so a full page with glass on is not rejected. */
export const GLASS_CSS_PAGE_MAX_BYTES = 2048
export const STYLE_MAX_BYTES = SHELL_CSS_MAX_BYTES + SITE_CSS_MAX_BYTES + SECTION_CSS_MAX_BYTES + BLOCK_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + GLASS_CSS_PAGE_MAX_BYTES
/** Raised from 200 (no-nanny G7). The byte caps above still size the per-page style budget. */
export const MAX_RULES = 1000
export const DATA_URL_MAX_CHARS = 4096

export const SECTION_ID = /^b_[a-z0-9]{4,16}$/
