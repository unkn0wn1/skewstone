// Byte caps for CSS. The numbers live in shared/budgets.ts.
//
// Do not derive the shell cap by subtracting the other allowances from STYLE_MAX_BYTES.
// That would let the shell grow into the block allowance. Do not fold the plugin reserve,
// the theme layer, chrome, focal rules or the shape allowance into the shell cap.
// STYLE_MAX_BYTES is the sum of the named allowances. A layout sheet's cap sits inside
// the block allowance and is not added again.

export {
  BLOCK_CSS_MAX_BYTES,
  CARD_LAYOUT_CSS_MAX_BYTES,
  CHROME_CSS_MAX_BYTES,
  COLUMNS_CSS_MAX_BYTES,
  COMPONENT_CSS_MAX_BYTES,
  COMPONENT_CSS_PAGE_MAX_BYTES,
  CTA_LAYOUT_CSS_MAX_BYTES,
  DARK_SECTION_CSS_MAX_BYTES,
  DATA_URL_MAX_CHARS,
  FAQ_COLUMNS_CSS_MAX_BYTES,
  FOCAL_CSS_MAX_BYTES,
  GALLERY_LAYOUT_CSS_MAX_BYTES,
  GLASS_CSS_PAGE_MAX_BYTES,
  HERO_COVER_CSS_MAX_BYTES,
  HERO_OPTIONS_CSS_MAX_BYTES,
  SEARCH_CSS_MAX_BYTES,
  MAX_RULES,
  PLUGIN_CSS_PAGE_MAX_BYTES,
  PRICING_CSS_MAX_BYTES,
  PRIMITIVES_CSS_MAX_BYTES,
  SECTION_CSS_MAX_BYTES,
  SHAPE_CSS_MAX_BYTES,
  SHELL_CSS_MAX_BYTES,
  SITE_CSS_MAX_BYTES,
  STATS_LAYOUT_CSS_MAX_BYTES,
  STYLE_MAX_BYTES,
  TEAM_CSS_MAX_BYTES,
  TESTIMONIALS_CSS_MAX_BYTES,
  TEXT_IMAGE_STYLE_CSS_MAX_BYTES,
  THEME_LAYER_CSS_MAX_BYTES,
  TIMELINE_CSS_MAX_BYTES,
} from '../budgets'

export const SECTION_ID = /^b_[a-z0-9]{4,16}$/
