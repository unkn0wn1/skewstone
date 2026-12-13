// What an agent loads from us, and the limits strict MCP clients enforce.
//
// Models we target have at least 256k tokens (22 Nov 2026). Half of that, 128k, is everything a
// normal connection loads. The other half stays for the conversation. A normal connection is the
// server instructions, the core tools/list, the guides and recipes, get_site (rules), behaviours
// and soul.md, plus one group fetched with load_tools. With no `?tools=` the list is the core set
// (get_site, list_ops, describe_op, load_tools, call_tool). Schemas for the rest arrive when the
// agent calls load_tools. `/agent/mcp?tools=all` (and any named `?tools=` group) is opt-in and is
// not this 128k. The full reply has its own cap below.
//
// The working set is the largest single load_tools group. That is content (pages, menus, media):
// a typical edit loads that group, not every group. get_site also embeds the personality. That
// text is the soul line, so the rules check uses the default personality.
//
// Characters are counted at 3 a token. tests/agent-mcp.test.ts holds the real text to these.

/** Smallest context window we design for. */
export const MIN_CONTEXT_TOKENS = 256_000
/** Everything a normal connection loads from us, together. */
export const AGENT_LOAD_BUDGET_TOKENS = 128_000
/**
 * Characters per token used to turn budgets into character limits. English prose is about 4 characters a token,
 * JSON schemas and ids nearer 3, so 3 is the cautious figure: a limit in characters never undercounts tokens.
 */
export const CHARS_PER_TOKEN = 3

/** Per-item budgets in tokens. They add up to AGENT_LOAD_BUDGET_TOKENS. */
export const AGENT_BUDGET_TOKENS = {
  /** MCP initialize instructions. Also capped by strict clients (SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS). */
  serverInstructions: 4_000,
  /** Default tools/list: the core discovery set plus load_tools and call_tool. Not `?tools=all`. */
  defaultToolList: 8_000,
  /**
   * Schemas load_tools returns for one group. content is the largest, so a page task is the
   * worst case this line covers. Other groups are smaller.
   */
  workingSet: 60_000,
  /** Every guide and recipe, including sitebuilder://guide/instructions (the server instructions again). */
  guides: 18_000,
  /** get_site / sitebuilder://you for one token, including all its rules at their largest. */
  rules: 10_000,
  /** Ready-made behaviours. Not built. Reserved so the next feature does not take the soul cap. */
  behaviours: 8_000,
  /** soul.md, the admin-edited AI personality, after comments are stripped. 13k tokens is 39,000 characters. */
  soul: 13_000,
  /** Unallocated, so one item can grow without taking from the others. */
  headroom: 7_000,
} as const

/**
 * The tools/list reply a client gets by default. Same number as AGENT_BUDGET_TOKENS.defaultToolList,
 * so it is inside the 128k and not a second copy.
 */
export const DEFAULT_TOOL_LIST_TOKENS = AGENT_BUDGET_TOKENS.defaultToolList

/**
 * tools/list when the address is `/agent/mcp?tools=all`: every name, description, input schema and
 * annotation. Opt-in for a client that wants every schema up front. Outside the 128k. Measured
 * 276,829 characters; the cap leaves about 53,000 characters so the next tools land here.
 */
export const FULL_TOOL_LIST_TOKENS = 110_000

/** Soft target for list_ops JSON (names, one-line summaries and group), role-filtered. A tool result, not part of the 128k load. */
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
