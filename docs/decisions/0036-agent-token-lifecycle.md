# 0036: The agent token lifecycle

- **Status:** Proposed. Spencer decided the points below on 15 Dec 2026.
- **Date:** 2026-12-15
- **Touches:** [0005](0005-rollback-and-approval.md), [0018](0018-agent-gateway.md), [0029](0029-every-write-undoable.md), [0031](0031-person-scoped-tokens.md), [0032](0032-credential-actions-follow-role.md), [0035](0035-one-policy-path-and-one-account-per-person.md).
- **See also:** the audit trail is [0038](0038-audit-log.md).

## Context

[ADR 0031](0031-person-scoped-tokens.md) puts the token with the person. [ADR 0005](0005-rollback-and-approval.md) says the token is that person. What is still loose is the life of the credential: how long it lasts, how it is revoked, and what happens to it when the person becomes an operator or loses the account. The policy check on each call is [0035](0035-one-policy-path-and-one-account-per-person.md).

## Decision

1. **A token is the person.** It has no role or powers of its own. On every call its principal is `resolvePrincipal(owner, site in the URL, token narrowing)` from 0035. Raising a person from Publisher to Editor raises their tokens at once; lowering or removing access lowers or stops them. An operator's token carries operator powers, **full god mode included**. Spencer agreed (15 Dec 2026): AIs are treated as staff, and responsibility sits with the human who mints and hands out the token. A token's own settings only narrow (read or draft, deny rules, limits, IP list, site list, expiry), as in 0031. A token has no role cap or operator scope: that is not part of this model. An AI key has its owner's rights on that site, minus those narrowings. The minting rules in 0031 and 0032 stay (never above the minter, never for a higher role, never for an operator unless you are one).
2. **Expiry is set at mint time, 90 days by default.** Every token gets an expiry when it is minted. Spencer decided (15 Dec 2026): the default is **90 days**, and **"never" is a deliberate opt-in** at mint time, not the default. A token that has expired is refused like a revoked one. Today the expiry exists (`agent_tokens.expires_at`, nullable), MCP `create_token` already defaults to 90 days (`TOKEN_DEFAULT_EXPIRY_DAYS` in `server/services/agent/tokens.ts`), but the GUI form treats a blank as never (`app/components/settings/agents/TokenForm.vue`). The GUI is changed to default to 90 days and to offer "never" as an explicit choice, and the default lives in core so GUI, REST and MCP agree.
3. **Revoke takes one click.** Revoking a token is a single action from its row in the token list (Settings, Agents, and the person's AI access). Today the row has a Revoke button followed by a browser confirm, so this is one click plus a confirm; the confirm is the only extra step.
4. **Audit fields for a token.** When a call comes through a token, the audit row records that token's id and its label or name, and never any part of the token value (no secret, no prefix). The trail is [0038](0038-audit-log.md).
5. **Promotion to operator pauses tokens minted by others.** When a person is made an operator, every active token owned by them that was created by someone else (`created_by` other than the owner; `created_by` is always a person, also when the mint came through a token) is paused, with the reason `owner_promoted_to_operator`. It is not resumed: it must be re-minted, by the owner, or by an operator who may act as them (who then takes on the responsibility for it). Tokens the owner made for themselves keep working. This stops a minter who holds the secret of a token for a plain user from gaining operator powers by accident. **Clearing the operator flag does not revive these paused tokens** (Spencer, 15 Dec 2026). That matches reactivation in [0035](0035-one-policy-path-and-one-account-per-person.md): restoring the person does not start a paused token. A token paused on promotion is replaced by a re-mint, because the other person still holds the secret. A token paused because the account was deactivated may be resumed or re-minted on purpose ([0035](0035-one-policy-path-and-one-account-per-person.md)). A later deactivation does not turn a promotion pause into one that can be resumed.
   - **The reason is visible.** The admin UI (Users and the person's tokens) and the token and AI access screen (Settings, Agents, and My account) show a notice: "Paused because this person became an operator. Someone else created this token, so it must be replaced." A paused token used over MCP or REST gets an error that names the reason and says to re-mint it.

Minting, changing, pausing, resuming and revoking a token are access settings, so they are exempt from undo ([ADR 0029](0029-every-write-undoable.md), amended in PR #282).

## Consequences

- An operator token reaches every site within its narrowing. Revoke is the control. `list_tokens` shows the owner's operator flag.
- A blank expiry is no longer "never". "Never" is an explicit choice at mint time.
- A minter who kept a token for someone else loses the use of it when that person becomes an operator, and clearing the flag does not hand it back.

## Migration outline

The install is dev only. One step, its own PR, run once:

1. **Tokens with no expiry become now plus 90 days.** Rows whose `expires_at` is null were not an opt-in: the GUI treated a blank as never. This step sets those to 90 days from the migration. After it, a missing expiry is only the deliberate "never" chosen at mint time. Tokens that already have an expiry are left as they are. Run this in the same change that makes "never" an explicit mint-time choice, so a new "never" is not rewritten.

No other token field is migrated. Existing operator tokens keep their current narrowing.
