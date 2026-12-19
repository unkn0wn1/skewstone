# 0043: Access, roles and tokens

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** the access half of [0005](0005-rollback-and-approval.md), [0022](0022-preview-links.md), [0030](0030-preview-links-role-parity.md), [0031](0031-person-scoped-tokens.md), [0032](0032-credential-actions-follow-role.md), [0035](0035-one-policy-path-and-one-account-per-person.md), [0036](0036-agent-token-lifecycle.md)

## Decision

The role of the person is the only allow rule. One person, one account. Sign-in is install-level. The operator flag is separate from a site role. A site admin invites and disables people on that site.

A token is that person. It lives in `install.db`. Each call is for the site in the URL, checked against that person's membership. A token may be narrowed, never widened. Minting a token for someone else stays inside the minter's role. Deny rules only remove rights. Step-up authentication was considered and is not required.

Expiry defaults to 90 days. "Never" is a choice made at mint time, not the default. `decideTokenExpiry` in `server/services/agent/token-expiry.ts` is the one function. Revoke is immediate. When an owner becomes an operator, tokens other people minted for them pause. That pause is decided and not in the code: nothing writes an `owner_promoted` reason.

`authorise()` is the one rights decision in the target. It is not a function yet. Rights today are `can()` scattered through services and handlers.

A preview link is a read-only draft link at `/s/<secret>` on the builder host, pinned to a draft, off unless the site turns it on. Create, list and revoke follow the same role checks for a person and for a token. Principal kind is not a reason to refuse.

The provider of a later sign-in (OIDC or SAML) does not grant a role. Company OpenID Connect sign-in is built as a relying party in [0053](0053-company-sign-in.md). The notes file beside 0035 is not a decision.

## Today and target

**Today.** Tokens live in `install.db`. `decideTokenExpiry` is the one expiry function. Preview-link, person-token and expiry tests pass. Rights are `can()` in services and handlers. There is no `authorise()` and no `owner_promoted` pause.

**Target.** `authorise()` is the one rights decision, called from `invoke()` for every operation ([0042](0042-one-core-and-ai-parity.md), plan PR 4 on PR #287). The promotion pause is the ADR 0036 step in that same plan, after the token area (plan PR 10).

## Consequences

- Preview-link, person-token and expiry tests already hold the parts that are built.
- The rights ratchet and the promotion pause are backlog until the code matches this record.
- Cloudflare Access in front of the builder is recommended, not required.
