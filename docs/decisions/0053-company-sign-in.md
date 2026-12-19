# 0053: Company sign-in with OpenID Connect

- **Status:** Proposed
- **Date:** 2026-12-20
- **See also:** [0043](0043-access-roles-and-tokens.md) (the provider does not grant a role), [0035 companion notes](0035-pluggable-authentication-notes.md) (design notes, not this feature)

## Decision

Company sign-in is Skewstone as an OpenID Connect relying party. A person signs in to the builder with Google Workspace, Microsoft Entra, Keycloak, or another generic issuer. Skewstone checks the ID token, links `(issuer, subject)` to an install identity, and opens the same `sb_session` as password sign-in.

This is not connector OAuth. Skewstone stays the authorization server for ChatGPT, claude.ai and Grok. The 0035 notes' sketch that makes the identity provider the MCP authorization server is not this feature.

The provider never grants a role, a membership, or the operator flag. Allowed email domains are required. Multi-tenant Entra issuers are refused. Google requires the `hd` claim. Just-in-time accounts are a per-provider switch, off by default, and create a person with no sites. An operator may require company sign-in for an email domain. Operators keep a password path. At least one operator must keep a password.

## Consequences

- Password remains the default. A small install with one operator and a password stays valid.
- Invite-by-SSO is a second path: the invite page offers the enabled providers, and the company email must match the invite.
- Back-channel and front-channel logout are later. Local Sign out and deactivate still end the builder session.
