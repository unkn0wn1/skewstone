// The caps table in docs/17-testing-and-budgets.md copies these constants.
// A parallel change to a cap fails here until that row is updated.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AGENT_BUDGET_TOKENS, AGENT_LOAD_BUDGET_TOKENS, AGENT_RULES_MAX_CHARS, LIST_OPS_TOKENS, MIN_CONTEXT_TOKENS, SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS, TOOL_DESCRIPTION_MAX_CHARS, TOOL_SUMMARY_MAX_BYTES } from '../shared/agent/context-budget'
import { BLOCK_CSS_MAX_BYTES, CARD_LAYOUT_CSS_MAX_BYTES, CHROME_CSS_MAX_BYTES, COLUMNS_CSS_MAX_BYTES, COMPONENT_CSS_MAX_BYTES, COMPONENT_CSS_PAGE_MAX_BYTES, CTA_LAYOUT_CSS_MAX_BYTES, DARK_SECTION_CSS_MAX_BYTES, DATA_URL_MAX_CHARS, FAQ_COLUMNS_CSS_MAX_BYTES, FOCAL_CSS_MAX_BYTES, GALLERY_LAYOUT_CSS_MAX_BYTES, GLASS_CSS_PAGE_MAX_BYTES, HERO_COVER_CSS_MAX_BYTES, MAX_RULES, PLUGIN_CSS_PAGE_MAX_BYTES, PRICING_CSS_MAX_BYTES, PRIMITIVES_CSS_MAX_BYTES, SECTION_CSS_MAX_BYTES, SHAPE_CSS_MAX_BYTES, SHELL_CSS_MAX_BYTES, SITE_CSS_MAX_BYTES, STATS_LAYOUT_CSS_MAX_BYTES, STYLE_MAX_BYTES, TEAM_CSS_MAX_BYTES, TESTIMONIALS_CSS_MAX_BYTES, TEXT_IMAGE_STYLE_CSS_MAX_BYTES, THEME_LAYER_CSS_MAX_BYTES, TIMELINE_CSS_MAX_BYTES } from '../shared/css/limits'
import { HOSTED_FONT_LIMIT, HOSTED_FONT_MAX } from '../shared/fonts'
import { GET_SITE_KIT_MAX_BYTES, KIT_PAGE_BATCH, LIST_SITE_KITS_MAX_BYTES } from '../shared/kits/payload'
import { PLUGIN_CSS_MAX_BYTES } from '../shared/plugins/limits'
import { SITE_VOICE_MAX_CHARS } from '../shared/site-voice'
import { SOUL_CHAR_LIMIT } from '../shared/soul'
import { DESIGN_GUIDE_MAX_CHARS } from '../server/services/agent/mcp-docs'

const doc = readFileSync(new URL('../docs/17-testing-and-budgets.md', import.meta.url), 'utf8')

/** Name as it appears in the constant column, file that column must name, live value. */
const rows: [string, string, number][] = [
  ['STYLE_MAX_BYTES', 'shared/css/limits.ts', STYLE_MAX_BYTES],
  ['SHELL_CSS_MAX_BYTES', 'shared/css/limits.ts', SHELL_CSS_MAX_BYTES],
  ['SITE_CSS_MAX_BYTES', 'shared/css/limits.ts', SITE_CSS_MAX_BYTES],
  ['SECTION_CSS_MAX_BYTES', 'shared/css/limits.ts', SECTION_CSS_MAX_BYTES],
  ['BLOCK_CSS_MAX_BYTES', 'shared/css/limits.ts', BLOCK_CSS_MAX_BYTES],
  ['PRIMITIVES_CSS_MAX_BYTES', 'shared/css/limits.ts', PRIMITIVES_CSS_MAX_BYTES],
  ['CARD_LAYOUT_CSS_MAX_BYTES', 'shared/css/limits.ts', CARD_LAYOUT_CSS_MAX_BYTES],
  ['DARK_SECTION_CSS_MAX_BYTES', 'shared/css/limits.ts', DARK_SECTION_CSS_MAX_BYTES],
  ['STATS_LAYOUT_CSS_MAX_BYTES', 'shared/css/limits.ts', STATS_LAYOUT_CSS_MAX_BYTES],
  ['TEAM_CSS_MAX_BYTES', 'shared/css/limits.ts', TEAM_CSS_MAX_BYTES],
  ['TESTIMONIALS_CSS_MAX_BYTES', 'shared/css/limits.ts', TESTIMONIALS_CSS_MAX_BYTES],
  ['TIMELINE_CSS_MAX_BYTES', 'shared/css/limits.ts', TIMELINE_CSS_MAX_BYTES],
  ['CTA_LAYOUT_CSS_MAX_BYTES', 'shared/css/limits.ts', CTA_LAYOUT_CSS_MAX_BYTES],
  ['GALLERY_LAYOUT_CSS_MAX_BYTES', 'shared/css/limits.ts', GALLERY_LAYOUT_CSS_MAX_BYTES],
  ['TEXT_IMAGE_STYLE_CSS_MAX_BYTES', 'shared/css/limits.ts', TEXT_IMAGE_STYLE_CSS_MAX_BYTES],
  ['FAQ_COLUMNS_CSS_MAX_BYTES', 'shared/css/limits.ts', FAQ_COLUMNS_CSS_MAX_BYTES],
  ['PRICING_CSS_MAX_BYTES', 'shared/css/limits.ts', PRICING_CSS_MAX_BYTES],
  ['COLUMNS_CSS_MAX_BYTES', 'shared/css/limits.ts', COLUMNS_CSS_MAX_BYTES],
  ['HERO_COVER_CSS_MAX_BYTES', 'shared/css/limits.ts', HERO_COVER_CSS_MAX_BYTES],
  ['PLUGIN_CSS_PAGE_MAX_BYTES', 'shared/css/limits.ts', PLUGIN_CSS_PAGE_MAX_BYTES],
  ['PLUGIN_CSS_MAX_BYTES', 'shared/plugins/limits.ts', PLUGIN_CSS_MAX_BYTES],
  ['COMPONENT_CSS_MAX_BYTES', 'shared/css/limits.ts', COMPONENT_CSS_MAX_BYTES],
  ['COMPONENT_CSS_PAGE_MAX_BYTES', 'shared/css/limits.ts', COMPONENT_CSS_PAGE_MAX_BYTES],
  ['GLASS_CSS_PAGE_MAX_BYTES', 'shared/css/limits.ts', GLASS_CSS_PAGE_MAX_BYTES],
  ['THEME_LAYER_CSS_MAX_BYTES', 'shared/css/limits.ts', THEME_LAYER_CSS_MAX_BYTES],
  ['CHROME_CSS_MAX_BYTES', 'shared/css/limits.ts', CHROME_CSS_MAX_BYTES],
  ['FOCAL_CSS_MAX_BYTES', 'shared/css/limits.ts', FOCAL_CSS_MAX_BYTES],
  ['SHAPE_CSS_MAX_BYTES', 'shared/css/limits.ts', SHAPE_CSS_MAX_BYTES],
  ['MAX_RULES', 'shared/css/limits.ts', MAX_RULES],
  ['DATA_URL_MAX_CHARS', 'shared/css/limits.ts', DATA_URL_MAX_CHARS],
  ['DESIGN_GUIDE_MAX_CHARS', 'server/services/agent/mcp-docs.ts', DESIGN_GUIDE_MAX_CHARS],
  ['HOSTED_FONT_MAX', 'shared/fonts.ts', HOSTED_FONT_MAX],
  ['HOSTED_FONT_LIMIT', 'shared/fonts.ts', HOSTED_FONT_LIMIT],
  ['LIST_SITE_KITS_MAX_BYTES', 'shared/kits/payload.ts', LIST_SITE_KITS_MAX_BYTES],
  ['GET_SITE_KIT_MAX_BYTES', 'shared/kits/payload.ts', GET_SITE_KIT_MAX_BYTES],
  ['KIT_PAGE_BATCH', 'shared/kits/payload.ts', KIT_PAGE_BATCH],
  ['MIN_CONTEXT_TOKENS', 'shared/agent/context-budget.ts', MIN_CONTEXT_TOKENS],
  ['AGENT_LOAD_BUDGET_TOKENS', 'shared/agent/context-budget.ts', AGENT_LOAD_BUDGET_TOKENS],
  ['AGENT_BUDGET_TOKENS.serverInstructions', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.serverInstructions],
  ['AGENT_BUDGET_TOKENS.defaultToolList', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.defaultToolList],
  ['AGENT_BUDGET_TOKENS.workingSet', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.workingSet],
  ['AGENT_BUDGET_TOKENS.guides', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.guides],
  ['AGENT_BUDGET_TOKENS.rules', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.rules],
  ['AGENT_BUDGET_TOKENS.behaviours', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.behaviours],
  ['AGENT_BUDGET_TOKENS.siteVoice', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.siteVoice],
  ['AGENT_BUDGET_TOKENS.headroom', 'shared/agent/context-budget.ts', AGENT_BUDGET_TOKENS.headroom],
  ['LIST_OPS_TOKENS', 'shared/agent/context-budget.ts', LIST_OPS_TOKENS],
  ['TOOL_DESCRIPTION_MAX_CHARS', 'shared/agent/context-budget.ts', TOOL_DESCRIPTION_MAX_CHARS],
  ['SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS', 'shared/agent/context-budget.ts', SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS],
  ['TOOL_SUMMARY_MAX_BYTES', 'shared/agent/context-budget.ts', TOOL_SUMMARY_MAX_BYTES],
  ['AGENT_RULES_MAX_CHARS', 'shared/agent/context-budget.ts', AGENT_RULES_MAX_CHARS],
  ['SOUL_CHAR_LIMIT', 'shared/soul/index.ts', SOUL_CHAR_LIMIT],
  ['SITE_VOICE_MAX_CHARS', 'shared/site-voice.ts', SITE_VOICE_MAX_CHARS],
]

function cells(row: string): string[] {
  return row.split('|').slice(1, -1).map((cell) => cell.trim())
}

describe('budget table', () => {
  it('copies each cap from the constant, in the caps table', () => {
    for (const [name, file, value] of rows) {
      const found = doc.split('\n').filter((line) => line.startsWith('|') && line.includes(`\`${name}\``))
      expect(found, name).toHaveLength(1)
      const [budget, constant, shown] = cells(found[0]!)
      expect(budget, name).toBeTruthy()
      expect(constant, name).toContain(file)
      expect(shown, name).toBe(value.toLocaleString('en-GB'))
    }
  })
})
