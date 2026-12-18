// What an agent loads from us, and the limits strict MCP clients enforce.
//
// Models we target have at least 256k tokens (22 Nov 2026). Half of that, 128k, is everything a
// normal connection loads. The other half stays for the conversation. A normal connection is the
// server instructions, the core tools/list, the guides and recipes, get_site (rules), behaviours
// and site voice, plus one load_tools reply. tools/list is the core set
// (get_site, list_ops, describe_op, load_tools, call_tool). The agent reads names from list_ops,
// then describe_op for one schema or load_tools for at most 8 names it is about to call.
// Any `?tools=` value is refused. Clients that can only call listed tools use call_tool.
// The server does not send tools/list_changed, so load_tools does not register tools.
//
// The working set is the largest load_tools reply: the 8 biggest schemas, plus a margin.
// A typical edit names fewer, smaller tools. get_site embeds site voice. The rules check uses
// the short unset sentence. The siteVoice line is the house style at its character cap, including
// the framing line, so a full voice still fits when it is also read as sitebuilder://site-voice.
// soul.md is the built-in assistant's personality and is not part of this load.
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
  serverInstructions: 2_000,
  /** Default tools/list: the core discovery set plus load_tools and call_tool. */
  defaultToolList: 8_000,
  /**
   * One load_tools reply: at most 8 tool schemas. The line covers the 8 largest schemas
   * plus a margin. A group does not fit in one call.
   */
  workingSet: 18_000,
  /** Every guide and recipe, including sitebuilder://guide/instructions (the server instructions again). */
  guides: 18_000,
  /** get_site / sitebuilder://you for one token, including all its rules at their largest. */
  rules: 10_000,
  /** Ready-made behaviours. Not built. Reserved so the next feature does not take another line's cap. */
  behaviours: 8_000,
  /**
   * Site voice at the validator's cap, including the framing line (shared/site-voice.ts).
   * 541 tokens is 1,623 characters, two more than the longest payload (1,621).
   */
  siteVoice: 541,
  /** Unallocated, so one item can grow without taking from the others. The old soul.md line (13,000) moved here, less site voice. */
  headroom: 63_459,
} as const

/**
 * The tools/list reply a client gets by default. Same number as AGENT_BUDGET_TOKENS.defaultToolList,
 * so it is inside the 128k and not a second copy.
 */
export const DEFAULT_TOOL_LIST_TOKENS = AGENT_BUDGET_TOKENS.defaultToolList

/** Soft target for list_ops JSON (names, one-line summaries and group), role-filtered. A tool result, not part of the 128k load. */
export const LIST_OPS_TOKENS = 6_100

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
