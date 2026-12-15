# 0042: One core and AI parity

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** the parity half of [0005](0005-rollback-and-approval.md), [0018](0018-agent-gateway.md), [0033](0033-page-ot-stays-gui-only.md), [0039](https://github.com/unkn0wn1/skewstone/pull/287)

## Decision

One registry is the list of operations. A person, the builder assistant and an agent token reach the same operations. The role of the person allows or refuses. A token's deny rules only take rights away. Clients differ by transport.

The shape, decided 15 December 2026: one `invoke()` validates, authorises, executes, and writes undo or audit. One REST API under `/api/v1` is generated from the registry. The GUI, the CLI and any later app are clients of that API and send the same bodies. MCP is generated from the same registry and calls `invoke()` in process. There is no separate agents API.

What the code does today is short of that. `invoke()` at `server/services/agent/operations.ts` parses and dispatches. It branches for the GUI, for chat and for a token, and it does not call `can()`. Two HTTP doors are still mounted, `/api/v1` and `/agent/v1`. There is no `server/services/policy/`.

One exception is deliberate. `apply_page_ops`, `undo_page_op` and `list_page_ops` stay GUI-only. They are the editor's page transport. The assistant and a token edit a page through the block operations, which call the same `applyPageOps`. Those three names are `GUI_ONLY_OPERATIONS`.

Access bypass for a token covers `/agent` only (`server/middleware/00.access.ts`). The target is the same bypass on the one API, for token callers. How long the old paths stay as aliases is an open question in the review, not a rule.

## Consequences

- [0039](https://github.com/unkn0wn1/skewstone/pull/287) is the long design this record replaces. Do not keep both as live decisions.
- The parity ratchet, the boundary test, and a check that the three GUI-only names are absent from the MCP registry are the gates. They are not written yet.
- Who may do what is [0043](0043-access-roles-and-tokens.md). Undo and audit are [0044](0044-undo-and-audit.md).
