/** Byte caps for custom CSS. Checked as UTF-8, not JavaScript string length.
 *  STYLE_MAX_BYTES started at 65536. The block allowance was 11206 (10240
 *  plus 512 for the contact details sheet, 243 for the divider and spacer sheet,
 *  160 for the prose quote sheet, and 51 for the logo-cloud link rule)
 *  before the video hero and the hero size moved into it. It covers sheets such as the match thermometer, the gift picker,
 *  contact details, the divider and spacer, a button group, a rich-text quote, and a logo cloud.
 *  The button group sheet fits in the spare under the previous 10995. Those sheets are appended only on pages that use them.
 *  Do not derive the shell cap from STYLE_MAX_BYTES - SITE_CSS_MAX_BYTES -
 *  SECTION_CSS_MAX_BYTES, or the shell can grow into the block allowance.
 *  The original shell cap was 24576 (65536 - 32768 - 8192). Menu A deleted the
 *  boxed hamburger, the narrow mega panel and a duplicate see-through weight
 *  rule, and the eight shell sheets still measured 29751 bytes. The cap is that
 *  measurement: 24576 plus the 5175 byte overrun. STYLE_MAX_BYTES grew by the
 *  same 5175, to 80951. Plugin CSS then reserves another 8192
 *  (PLUGIN_CSS_PAGE_MAX_BYTES). A worst-case page is every named allowance at
 *  its cap, and that sum is STYLE_MAX_BYTES. Do not fold the plugin reserve
 *  into the shell cap.
 *  Per-type site CSS (component_settings, 3 Dec 2026) reserves another 8192.
 *  Honest budget: every built-in sheet has a named allowance, and the page cap is
 *  the sum. The block allowance grew by HERO_VIDEO_CSS (2217) and HERO_SIZE_CSS
 *  (417), to 13840. The eleven block sheets measure 13821, so the 19-byte spare
 *  stays. HERO_LAYOUT_CSS is 2750 and is emitted only when a Hero uses split or
 *  text. The allowance grew by those 2750 bytes, to 16590. The twelve block
 *  sheets measure 16571, so the 19-byte spare stays. THEME_LAYER_CSS_MAX_BYTES is the showcase layer after the site sanitiser
 *  (source 4098, emitted 4043). Radii, type scale, spacing and shadow are the showcase shape. The radial closing
 *  band is :where(.cta-band).tone-accent, so it stays on the band and does not paint split or panel.
 *  CHROME_CSS_MAX_BYTES is the consent banner (916),
 *  both logo-pill rules (113) and the font reserve (1333): @font-face for the three
 *  longest families the brand schema allows (1014: Atkinson Hyperlegible, Source
 *  Serif 4 and Space Grotesk; a site may load any three of six, not all six), a
 *  heading rule at the 160-character maximum (218), and the body stack grown from
 *  the 59-character default to 160 (101). FOCAL_CSS_MAX_BYTES is 1024. The longest
 *  focal rule is 41 bytes and the next is 39, so 26 distinct worst-case rules are
 *  1016 and 8 bytes remain.
 *  SHAPE_CSS_MAX_BYTES is the longest brand-shape rewrite of the theme sheet: the caps
 *  heading rule (104), the framed-photo rule (129), two newlines (one between the rules
 *  and one after) and the longest :root growth past today's values (2, a lifted shadow
 *  and airy spacing). 104 + 129 + 2 + 2 = 237.
 *  A brand with no shape adds nothing, so the shell measurement stays 29846 of 29865. The theme sheet is 114 bytes
 *  longer than before the band selectors moved into :where(): those wraps, the accent button rule also matching an
 *  open layout, and --btn-hover on that rule. .btn:hover stays at (0, 2, 0) and reads --btn-hover, so the accent
 *  button keeps the surface colour and a later (0, 1, 0) rule does not cancel hover. The 19-byte spare stays.
 *  Do not fold the theme layer, the chrome reserve, the focal reserve or the shape
 *  allowance into the shell cap.
 *  SK_PRIMITIVES_CSS is 1203 and CARD_LAYOUT_CSS is 1086. The primitive sheet is
 *  emitted only when a section uses a primitive. The card-layout sheet is emitted
 *  only when a CardGrid uses plain, overlay, rows or a label. The allowance grew
 *  by those 2289 bytes, to 18879. The fourteen block sheets measure 18860, so the
 *  19-byte spare stays.
 *  The dark-section sheet is 252 bytes, generated from the brand's colours, and is
 *  emitted only when a section sets background to dark. Every brand writes 6-digit
 *  hex, so the sheet is that size for every brand. The allowance grew by those 252
 *  bytes, to 19131. The fifteen block sheets measure 19112, so the 19-byte spare stays.
 *  STATS_LAYOUT_CSS is 919. It is emitted only when a Stats section uses plain
 *  or band. Plain and band share stats-open, and the rule colour is one custom
 *  property that band overrides. The allowance grew by those 919 bytes, to 20050.
 *  The sixteen block sheets measure 20031, so the 19-byte spare stays.
 *  TEAM_CSS is 845. It is emitted only when a page has a Team. Square photos,
 *  round portraits and the single column stay on the primitive sheet. The
 *  allowance grew by those 845 bytes, to 20895. The seventeen block sheets
 *  measure 20876, so the 19-byte spare stays.
 *  TESTIMONIALS_CSS is 783 and is emitted only when a page has a Testimonials
 *  section. It follows the theme layer, after the team sheet. The
 *  allowance grew by those 783 bytes, to 21678. The eighteen block sheets
 *  measure 21659, so the 19-byte spare stays.
 *  TIMELINE_CSS is 1073. It is emitted only when a page has a Timeline. Steps and
 *  milestones share timeline-line, and the mark size is one custom property that
 *  milestones overrides. Agenda reuses the list, rule, head and text-link primitives.
 *  The allowance grew by those 1073 bytes, to 22751. The nineteen block sheets
 *  measure 22732, so the 19-byte spare stays.
 *  CTA_LAYOUT_CSS is 1285. It is emitted only when a Call to action uses split
 *  or panel. Split and panel share cta-open. The flat fill and the card colour
 *  are custom properties that the tone sets and the panel overrides. Accent ink
 *  and the accent button are the band's rules, shared with :where(.cta-open.tone-accent) a.btn.
 *  The allowance grew by those 1285 bytes, to 24036. The twenty block sheets
 *  measure 24017, so the 19-byte spare stays.
 *  GALLERY_LAYOUT_CSS is 323. It is emitted only when a Gallery uses mosaic
 *  or columns. Mosaic reuses the square crop on the primitive sheet, and both
 *  layouts share gallery-open with one custom property for the span. The
 *  allowance grew by those 323 bytes, to 24359. The twenty-one block sheets
 *  measure 24340, so the 19-byte spare stays.
 *  TEXT_IMAGE_STYLE_CSS is 1203. It is emitted only when a TextAndImage section
 *  uses bleed or overlap. Both share split-open. The pull and the photo radius
 *  are custom properties that overlap sets, and bleed adds overflow-x: clip.
 *  The overlap card fill is .sk-fill, already in the primitive sheet. The allowance
 *  grew by those 1203 bytes, to 25562. The twenty-two block sheets measure 25543,
 *  so the 19-byte spare stays.
 *  FAQ_COLUMNS_CSS is 248. It is emitted only when an FAQ uses columns. The
 *  two columns are .sk-c2 from the primitive sheet, so this sheet does not
 *  repeat that grid. The allowance grew by those 248 bytes, to 25810. The
 *  twenty-three block sheets measure 25791, so the 19-byte spare stays.
 *  PRICING_CSS is 1306. Plans reuse the shell's .tiers grid and .tier card.
 *  A price list and a feature list add .sk-list rather than a new list reset.
 *  Both layouts share .price, and the mark colour is one custom property that a
 *  highlighted item overrides. The sheet is emitted only when a page has a Pricing
 *  section. The allowance grew by those 1306 bytes, to 27116. The twenty-four block
 *  sheets measure 27097, so the 19-byte spare stays.
 *  COLUMNS_CSS is 876. It is emitted only when a page has a Columns section.
 *  From 700px the columns are a grid placed by data-col, and grid-row keeps every
 *  column on one row when the reading order is not left to right. Below that they
 *  stack, and an empty column is hidden. The allowance grew by 846, then by 30 for
 *  that row rule, to 27992. The twenty-five block sheets measure 27973, so the
 *  19-byte spare stays.
 *  HERO_COVER_CSS is 452. It is emitted only when a cover hero has an eyebrow
 *  or a second button. The measured block sheets grow by those 452 bytes, to
 *  28425. The block allowance stays 131072. The page cap was 400027.
 *  The phone menu rule then added 97 bytes to the theme sheet. It does not fit
 *  in the 19 bytes left, so the shell cap and the page cap each grew by those
 *  97 bytes. The shell measures 29943 of 29962. The page cap is 400124. The
 *  19-byte spare stays. */
export const SECTION_CSS_MAX_BYTES = 32768
export const SITE_CSS_MAX_BYTES = 131072
export const SHELL_CSS_MAX_BYTES = 29962
/** Shared primitives (columns, treatments, media ratios, a text link). Exact bytes of SK_PRIMITIVES_CSS. */
export const PRIMITIVES_CSS_MAX_BYTES = 1203
/** CardGrid plain, overlay, rows and the label. Exact bytes of CARD_LAYOUT_CSS. */
export const CARD_LAYOUT_CSS_MAX_BYTES = 1086
/** Dark section variable swap. Exact bytes of darkSectionCss for any brand (6-digit hex). */
export const DARK_SECTION_CSS_MAX_BYTES = 252
/** Stats plain and band. Exact bytes of STATS_LAYOUT_CSS. */
export const STATS_LAYOUT_CSS_MAX_BYTES = 919
/** Team grid, list and names. Exact bytes of TEAM_CSS. */
export const TEAM_CSS_MAX_BYTES = 845
/** Testimonials grid, feature quote and strip. Exact bytes of TESTIMONIALS_CSS. */
export const TESTIMONIALS_CSS_MAX_BYTES = 783
/** Timeline steps, milestones and agenda. Exact bytes of TIMELINE_CSS. */
export const TIMELINE_CSS_MAX_BYTES = 1073
/** Call to action split and panel. Exact bytes of CTA_LAYOUT_CSS. */
export const CTA_LAYOUT_CSS_MAX_BYTES = 1285
/** Gallery mosaic and columns. Exact bytes of GALLERY_LAYOUT_CSS. */
export const GALLERY_LAYOUT_CSS_MAX_BYTES = 323
/** TextAndImage bleed and overlap. Exact bytes of TEXT_IMAGE_STYLE_CSS. */
export const TEXT_IMAGE_STYLE_CSS_MAX_BYTES = 1203
/** FAQ columns. Exact bytes of FAQ_COLUMNS_CSS. */
export const FAQ_COLUMNS_CSS_MAX_BYTES = 248
/** Pricing plans and list. Exact bytes of PRICING_CSS. */
export const PRICING_CSS_MAX_BYTES = 1306
/** Columns grid. Exact bytes of COLUMNS_CSS. */
export const COLUMNS_CSS_MAX_BYTES = 876
/** Cover eyebrow and second button. Exact bytes of HERO_COVER_CSS. */
export const HERO_COVER_CSS_MAX_BYTES = 452
export const BLOCK_CSS_MAX_BYTES = 131072
export const PLUGIN_CSS_PAGE_MAX_BYTES = 32768
/** The site's CSS for one section type (component_settings), and what one page may carry of it in total. */
export const COMPONENT_CSS_MAX_BYTES = 16384
export const COMPONENT_CSS_PAGE_MAX_BYTES = 32768
/** Liquid Glass (ADR 0027): the step-aside rules, the plugin step-aside rules and one tint rule per hookable type
 *  (tests/glass.test.ts sums them). Emitted only on glass pages, so a full page with glass on is not rejected. */
export const GLASS_CSS_PAGE_MAX_BYTES = 2048
/** Largest built-in theme layer, as the page ships it (sanitiser emit, not the source text). */
export const THEME_LAYER_CSS_MAX_BYTES = 4043
/** Consent banner, both logo-pill rules, and the largest font rewrite of the theme sheet. */
export const CHROME_CSS_MAX_BYTES = 2362
/** Focal-point rules. 26 longest distinct rules are 1016 bytes; 8 bytes remain. */
export const FOCAL_CSS_MAX_BYTES = 1024
/** Caps headings (104), framed photos (129), the newline between those rules, and the longest :root growth (2). */
export const SHAPE_CSS_MAX_BYTES = 237
export const STYLE_MAX_BYTES = SHELL_CSS_MAX_BYTES + SITE_CSS_MAX_BYTES + SECTION_CSS_MAX_BYTES + BLOCK_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + GLASS_CSS_PAGE_MAX_BYTES + THEME_LAYER_CSS_MAX_BYTES + CHROME_CSS_MAX_BYTES + FOCAL_CSS_MAX_BYTES + SHAPE_CSS_MAX_BYTES
/** Raised from 200 (no-nanny G7). The byte caps above still size the per-page style budget. */
export const MAX_RULES = 1000
export const DATA_URL_MAX_CHARS = 4096

export const SECTION_ID = /^b_[a-z0-9]{4,16}$/
