// What an agent loads from us, and the limits strict MCP clients enforce.
// The numbers live in shared/budgets.ts.
//
// A normal connection is the server instructions, the core tools/list, the guides and recipes,
// get_site (rules), behaviours and site voice, plus one load_tools reply. tools/list is the core set
// (get_site, list_ops, describe_op, load_tools, call_tool). The agent reads names from list_ops,
// then describe_op for one schema or load_tools for at most 8 names it is about to call.
// Any `?tools=` value is refused. Clients that can only call listed tools use call_tool.
// The server does not send tools/list_changed, so load_tools does not register tools.
//
// The working set is the largest load_tools reply: the biggest schemas, plus a margin.
// A typical edit names fewer, smaller tools. get_site embeds site voice. The rules check uses
// the short unset sentence. The siteVoice line is the house style at its character cap, including
// the framing line, so a full voice still fits when it is also read as sitebuilder://site-voice.
// soul.md is the built-in assistant's personality and is not part of this load.
//
// tests/agent-mcp.test.ts holds the real text to these budgets.

import { CHARS_PER_TOKEN } from '../budgets'

export {
  AGENT_BUDGET_TOKENS,
  AGENT_LOAD_BUDGET_TOKENS,
  AGENT_RULES_MAX_CHARS,
  CHARS_PER_TOKEN,
  DEFAULT_TOOL_LIST_TOKENS,
  LIST_OPS_TOKENS,
  MIN_CONTEXT_TOKENS,
  SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS,
  TOOL_DESCRIPTION_MAX_CHARS,
  TOOL_SUMMARY_MAX_BYTES,
} from '../budgets'

export const budgetChars = (tokens: number) => tokens * CHARS_PER_TOKEN
