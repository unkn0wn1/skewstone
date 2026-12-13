// How much an AI agent may have to load from us, and the limits strict MCP clients enforce.
// Revised 2 Dec 2026: the tool list grew with the site-management tools (full equality of tools), so it took 18k tokens
// from headroom (14k) and the unbuilt behaviours (4k). The total is unchanged.
// Revised 3 Dec 2026: the plugin starter and per-type component tools took 2k tokens from headroom (6k to 4k).
// Revised 7 Dec 2026: create_token and rotate_token took 2k tokens from headroom (4k to 2k).
// Revised 11 Dec 2026: default tools/list shrank to core discovery (get_site, list_ops, describe_op + helpers);
// DEFAULT_TOOL_LIST_TOKENS dropped from 40k to 8k (still a slice of toolList, not extra). Full ?tools=all unchanged.
// Revised 12 Dec 2026: preview-link tools (ADR 0030) took 2k tokens from behaviours (6k to 4k) into toolList.
// Revised 12 Dec 2026: soul read/proposal tools took 2k tokens from behaviours (4k to 2k) into toolList.
// Revised 12 Dec 2026: media crop and alt-suggestion tools took the last 2k of behaviours (2k to 0) into toolList.
// Revised 12 Dec 2026: domain tools took 2k into toolList (1k from headroom, 1k from guides).
// Revised 12 Dec 2026: list_sites and create_site (ADR 0031) took 1k from serverInstructions (measured 8.1k of 12k chars).
// Revised 12 Dec 2026: page-brief tools took 3k from guides into toolList. The tools glance lists name and level
// (describe_op still has each summary) and the rules guide no longer repeats every manage-tool name.
// Revised 13 Dec 2026: publish_page and publish_site_part took 1k from rules into toolList.
// Revised 13 Dec 2026: page history (get_page_version, checkpoint_page, restore_page_from_bin) took 2k into toolList
// and 1k into guides. The tools glance lists every name, and it no longer fit. Both came from the soul cap
// (48,000 characters the AI sees, down to 39,000). The personality text the AI sees is unchanged.
// Measured tool list 262.7k chars. Guides were 42,052 against the previous 42k cap.
// Revised 13 Dec 2026: publish records (list_reviews, get_review, add_review_comment) took 1k into toolList
// from the soul cap (39,000 characters down to 36,000). Measured tool list 266.9k chars against the 88k cap.
// Revised 13 Dec 2026: site parts by id took 3k into toolList from the soul cap (36,000 characters down to
// 27,000). Measured tool list 273.0k chars against the 89k cap.
// Revised 13 Dec 2026: admin change screens took 1k into toolList from the soul cap (27,000 characters down
// to 24,000). Measured tool list 276.6k chars against the 92k cap.
// Revised 13 Dec 2026: get_media fit in the 93k tool-list cap. Measured tool list 277.9k of 279k characters
// (about 1.1k to spare).
// Revised 13 Dec 2026: builder lists and settings screens took 5k into toolList from the soul cap
// (24,000 characters the AI sees, down to 9,000). Measured tool list 290.6k chars against the 93k cap.
// Guides were 42,666 of 45,000. The personality text the AI sees is unchanged.
// Measured tool list about 257.5k chars against the previous 85k-token cap. get_site at the rules cap is 26.3k of 30k.
// Decided 22 Nov 2026: target models have at least 256k tokens of context, and everything an agent loads from us
// (server instructions, the tool list, guides and recipes, its rules, behaviours and soul.md) must fit in 128k tokens,
// leaving the other half for the conversation and tool results. tests/agent-mcp.test.ts holds the real text to these.

/** Smallest context window we design for. */
export const MIN_CONTEXT_TOKENS = 256_000
/** Everything an agent loads from us, together. */
export const AGENT_LOAD_BUDGET_TOKENS = 128_000
/**
 * Characters per token used to turn budgets into character limits. English prose is about 4 characters a token,
 * JSON schemas and ids nearer 3, so 3 is the cautious figure: a limit in characters never undercounts tokens.
 */
export const CHARS_PER_TOKEN = 3

/** Per-item budgets in tokens. They add up to AGENT_LOAD_BUDGET_TOKENS. */
export const AGENT_BUDGET_TOKENS = {
  /** MCP initialize instructions. Also capped by strict clients (SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS). */
  serverInstructions: 3_000,
  /** The whole tools/list reply with every group shown (?tools=all): every name, description, input schema and annotation. */
  toolList: 98_000,
  /** Every guide and recipe resource, including the full instructions (prompts reuse the recipe text). */
  guides: 15_000,
  /** get_site / sitebuilder://you for one token, including all its rules at their largest. */
  rules: 9_000,
  /** Ready-made behaviours (not built yet). The reserve was spent on the tool list (12 Dec 2026). */
  behaviours: 0,
  /** soul.md, the admin-edited AI personality (shared/soul; comments stripped before counting). */
  soul: 3_000,
  /** Unallocated, so one item can grow without re-planning. Spent on the domain tools (12 Dec 2026). */
  headroom: 0,
} as const

/**
 * The tools/list reply a client gets by default (core: get_site, list_ops, describe_op + load_tools/call_tool).
 * Part of toolList, not extra. Measured ~3–4k tokens after cheap discovery (11 Dec 2026); budget leaves room.
 * Role-filtered name index is list_ops (~1–2k tokens), not this list.
 */
export const DEFAULT_TOOL_LIST_TOKENS = 8_000

/** Soft target for list_ops JSON (names + one-line summaries + group), role-filtered. Admin index is a tool result, not part of the 128k load. Publish records pushed it past 15,000 characters (13 Dec 2026). */
export const LIST_OPS_TOKENS = 6_000

export const budgetChars = (tokens: number) => tokens * CHARS_PER_TOKEN

// Strict clients. These are limits other people's software enforces, not ours.
/** Claude Code cuts every tool description and the server instructions at 2048 characters. */
export const TOOL_DESCRIPTION_MAX_CHARS = 2048
/** The instructions may be longer, but their first part must stand alone within Claude Code's 2048 characters. */
export const SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS = 2048
/**
 * Codex keeps about 1000 bytes of a plugin-installed server's tool description (OpenAI function descriptions: 1024
 * characters). So the first line of every description (what the tool is and does) must fit in 1000 bytes by itself.
 */
export const TOOL_SUMMARY_MAX_BYTES = 1000

/** Saved rules on one token, as compact JSON (get_site pretty-prints them, about a third longer). Leaves the rest of the rules budget for the other get_site fields. */
export const AGENT_RULES_MAX_CHARS = 18_000
