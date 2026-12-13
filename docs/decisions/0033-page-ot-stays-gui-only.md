# 0033: Page OT stays GUI-only

- **Status:** Accepted
- **Date:** 2026-12-13
- **Touches:** [0005](0005-rollback-and-approval.md) (a token and a session reach the same outcomes), [0018](0018-agent-gateway.md) (the page editor calls the GUI-only OT ops), [0029](0029-every-write-undoable.md) (page OT is the draft pipeline)

## Context

ADR 0005 says a token is the person. The parity work moved builder screens onto shared ops, so a token and a session get the same result. Three ops stayed in `GUI_ONLY_OPERATIONS`: `apply_page_ops`, `undo_page_op` and `list_page_ops`. They are the page editor's real-time transport. The editor queues ops and the server applies them with `applyPageOps`. ADR 0029 counts that path as the draft pipeline.

## Decision

These three stay GUI-only. That is a deliberate exception to ADR 0005 parity. They are the editor's collaborative transport: a batch of ops at a base revision, a per-op undo, and the history rail. They are not a second content model.

The AI reaches the same drafts through the block-edit ops. Those ops call the same `applyPageOps` (`ChangeHandle.editPage` in `server/services/agent/changes.ts`, and the chat handlers in `server/services/agent/chat-ops.ts`). The writes are content changes, so `discard_change` throws a draft away and `undo_change` takes a published one back.

Checked against the client op schema (`opSchema` in `shared/ops.ts`). Nothing a client op can write is reachable only through these three:

| Editor op | What it writes | AI path |
| --- | --- | --- |
| `add_block` | a section (type, props, optional CSS, optional caller-chosen id) | `add_component` writes type, props, index and `after_block_id`. CSS is `set_block_css` on the id the server returns. The caller-chosen id is the editor's optimistic id; the server assigns one for the AI. |
| `update_props` | props, including unset | `edit_component` |
| `move_block` | order | `move_component` |
| `remove_block` | removal | `remove_component` |
| `set_block_css` | section CSS | `set_block_css` |
| `set_meta` title and slug | title and address | `set_page_details`, on MCP and in chat |
| `set_meta` `parentId` | the parent page | `set_page_details` on MCP (`parent_id`) and in chat (`parentId`). `create_page` and `create_pages` still set the parent when the page is created (`parent_path`, or `parent_ref` inside one `create_pages` call). |
| `set_seo` title, description, noindex | search title, description, and whether search engines may list the page | `set_page_details`, on MCP and in chat |
| `set_seo` image and canonical | social image and canonical URL | `set_page_details` on MCP and in chat (`image`, `canonical`). |

`restore_block` is the inverse stored for undo. It is not a client op.

The page inspector sends title, address, search title, search description and noindex. The OT schema also accepts a parent, a social image, a canonical URL, a caller-chosen section id, and CSS on `add_block`. Chat `set_page_details` writes the parent, the image and the canonical URL through `applyPageOps`. Section CSS is `set_block_css`.

`undo_page_op` undoes one stored op. The AI undoes the content change: `discard_change` while it is open, `undo_change` after publish. An intermediate draft is the remaining ops applied again. `list_page_ops` is the history rail, not a page outcome.

## Consequences

- `GUI_ONLY_OPERATIONS` is these three. The audit holds them as a justified exception (`scripts/audit-mcp-tools.ts`), not a parity gap.
- Do not add MCP twins of `apply_page_ops`, `undo_page_op` or `list_page_ops`.
- MCP `set_page_details` was the narrower input when this was accepted: title, slug, search title, search description and noindex. The amendment below gives it the parent, the social image and the canonical URL.

## Amendment, 13 December 2026: MCP set_page_details matches chat

The check above found three draft fields only the chat input wrote: the parent, the social image and the canonical URL. That split was two input schemas for one op. Both surfaces now derive from `pageDetailsChange` in `server/services/agent/schemas.ts`. MCP wraps it with `mcpSnakeSchema`, so the parent is `parent_id`. Chat still sends `parentId`. Both call `pageDetailOps`, then `applyPageOps`, and the write stays a content change (`discard_change` while it is open, `undo_change` after publish).

The checks are the ones the page draft already applies. A parent that is missing or on another site is not found (`requirePage` is site-scoped). A cycle is refused (`A page can't be inside itself`). The canonical URL must be `https`. The social image must be a media id that is already in this site's library. `page.edit` is still the right, for a token and for chat.
