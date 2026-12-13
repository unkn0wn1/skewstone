# 0032: Credential actions follow the role

- **Status:** Accepted (Spencer, 13 Dec 2026: option A, full parity)
- **Date:** 2026-12-13
- **Touches:** [0005](0005-rollback-and-approval.md) (access is the only rule), [0018](0018-agent-gateway.md) (the 11 Dec hold that left two-factor reset and the backup key GUI-only), [0028](0028-local-backups.md) (a backup holds every site), [0029](0029-every-write-undoable.md) (exempt undo), [0031](0031-person-scoped-tokens.md) (the role ceiling on `owner_user_id`)

## Context

Minting a token for someone else, resetting two-factor sign-in, and creating the backup key are account-security actions. They were held out of MCP while an owner decision was pending. ADR 0005 already says a token is the person: `can()`, `canOnSite()` and `principalOnSite()` are the only authorization. A second rulebook for credentials would disagree with that.

## Decision

Credential actions are ordinary operations. The token's role on the site in the URL is the authority. There is no separate rulebook for them, and no new default-deny.

- `reset_user_totp` needs `users.manage` (`manage_users`). A reset cannot go above the caller's role on that site: it uses the same comparison as minting a token, so an equal role is allowed and only an operator can reset an operator. Resetting your own stays refused. `create_backup_key` needs `backups.manage` (`manage_backups`). On a multisite install the backup key is still only from site #1, or by an operator, because a backup holds every site (ADR 0028).
- `create_token` with `owner_user_id` is how one person mints a token for another. The minted token's role cannot exceed the minter's. A token made for someone else is pinned to sites where the minter may act as them. A token that mints a token stays inside its parent's reach. That ceiling is the one in ADR 0031.
- Owners narrow further with the deny rules they already set (`shared/agent/rules.ts`). Those rules are unchanged.
- A step-up was considered and deferred. Nothing in the server asks for a second confirmation, a re-entered password, or a fresh two-factor challenge. The tool text still asks the assistant to say what it will change. The server does not require that.

Undo stays exempt (ADR 0029). A two-factor reset cannot be undone. A backup key is shown once, and the audit log stores the fingerprint only.

## Consequences

- An admin token can reset two-factor sign-in for an editor or another admin, and cannot reset an operator. An operator can reset an admin. A publisher cannot. An admin can create the backup key. A token limited to other sites is refused before the call.
- These tools sit in the site-admin group. They are not in the default `tools/list`.
- ADR 0031 still decides who a token is, and how a site is chosen.
