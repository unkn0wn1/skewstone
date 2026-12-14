# 0037: Mail per site, with an install-level fallback

- **Status:** Proposed. Spencer decided the points below on 15 Dec 2026.
- **Date:** 2026-12-15
- **Supersedes in part:** [0021](0021-multisite.md) (install-level "email delivery", one mailer for invites, resets and system mail).
- **Touches:** [0015](0015-gmail-workspace-mail.md) (the transport stays the Gmail API; this record chooses which mailer sends), [0035](0035-one-policy-path-and-one-account-per-person.md) (the account the mail is about).

## Context

Mail is per site in the code, although [0021](0021-multisite.md) listed email delivery as install level. Invites, password resets and site notifications need a sender, and a site may have none.

## Decision

**Mail is per site, with an optional install-level mailer as the fallback.** Each site keeps its own transport and from address. Operators may also set up one global mailer in `install.db` (for example a TechGlint mailer).

- **Site-originated mail** (invites to that site, and the site's notifications such as publish and agent alerts) uses the site mailer if one is configured, otherwise the global mailer.
- **Password reset** uses the mailer of the site of the domain the request was made on, otherwise the global mailer. Today reset looks in the request's site file (`requestPasswordReset` in `server/services/auth.ts`), which for the one admin origin is site #1; a host-based choice needs host routing on the builder.
- If neither mailer exists, no mail is sent. An invite then returns the one-time link and `emailConfigured: false`. A reset gives the same response whether or not the account exists, and an operator can issue a link.
- `emailConfigured` is from PR #276, not yet on `main`.

This is the one exception to 0021's "no inheritance between site and install settings": the site mailer wins, and the install mailer is used only when the site has none.

## What changes from 0021

| 0021 said | Now | Why |
| --- | --- | --- |
| Install level includes "email delivery", one mailer for invites, resets and system mail. | Mail is per site, with an optional install-level mailer used only as a fallback. | Spencer's decision. Site senders come first; the fallback covers sites without one. |

## Consequences

- A site with its own mailer sends as that mailer. A site without one uses the global mailer when an operator has set one up.
- With neither mailer, an invite still hands back the one-time link, and a reset does not reveal whether the account exists.

## Open point

Whether a global mailer may replace the site's from address, or always sends as its own. This record assumes the site's from address is kept for site mail when the mailer allows it.

## Migration outline

One step, its own PR, on the operators' Global settings screen from [0035](0035-one-policy-path-and-one-account-per-person.md):

1. An optional global mailer in `install.db`. Existing site mailers stay as they are. Sends follow the decision above: the site mailer, else the global one.
