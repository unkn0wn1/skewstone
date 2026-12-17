# 0030: Preview links follow access, not principal kind

- **Status:** Accepted
- **Date:** 2026-12-12
- **Supersedes in part:** [0022](0022-preview-links.md) decision D3 (people only)
- **Touches:** [0005](0005-rollback-and-approval.md) (access is the only rule), [0018](0018-agent-gateway.md) (one operation table), [0022](0022-preview-links.md), [0029](0029-every-write-undoable.md)

## Context

ADR 0022 D3 said agent tokens and the assistant could not make, list or end preview links. That disagreed with ADR 0005: whatever a person can do, a token for that person can do, checked only by `can()` (and the owner's deny rules).

## Decision

Preview-link create, list, status, revoke and revoke-all are ordinary registry ops (`preview_links_status`, `list_preview_links`, `create_preview_link`, `revoke_preview_link`, `revoke_all_preview_links`). Session, token and assistant principals share the same service path. Authorization is the existing role checks: `preview.share` for a page, `settings.manage` for an agent change; revoke one is the maker or an admin; revoke all is admin. There is no principal-kind rejection.

Undo (ADR 0029): `create_preview_link` is snapshot (undo revokes the link); `revoke_preview_link` and `revoke_all_preview_links` stay credential-exempt.

## Consequences

- MCP and `/agent/v1` expose the same tools the builder already called through `invoke`.
- A token cannot share more than its owner's role; a publisher token still cannot share an agent change.
- ADR 0022 D1 (separate host) was withdrawn on 17 December 2026. D2 (pinned), D4 (expiry) and D5 (who can share by role) stand.
