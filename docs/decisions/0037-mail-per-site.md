# 0037: Mail per site, with an install-level fallback

- **Status:** Accepted (Spencer, 15 Dec 2026). The from-address rule was decided the same day at 02:01 ICT. Built: the install mailer lives in `install.db`, sites with no mailer fall back to it, and Global, Mail is the operator screen.
- **Date:** 2026-12-15
- **Supersedes in part:** [0021](0021-multisite.md) (install-level "email delivery", one mailer for invites, resets and system mail).
- **Touches:** [0015](0015-gmail-workspace-mail.md) (the transport stays the Gmail API; this record chooses which mailer sends), [0035](0035-one-policy-path-and-one-account-per-person.md) (the account the mail is about).

## Context

A small company sets up the install, then looks after several customer sites, or a few of its own. It does the groundwork once, including an install-level mailer with a from address the operator chooses. A site that has not set up its own mailer uses that one, and it may never set one up.

Mail is per site in the code, although [0021](0021-multisite.md) listed email delivery as install level.

## Decision

**Mail is per site, with an install-level mailer as the fallback.** The operator sets up the install mailer first. A site uses its own mailer when it has one.

1. **The install mailer has its own default from address**, set by the operator.
2. **A site with no mailer sends through the install mailer.** If the site has set a from address, the mail is sent from that address when the install transport is allowed to send for it. If the site has no from address, the mail is sent from the install default. If the transport refuses the site's address, the mail is sent from the install default and reply-to is set to the site's address. The site's mail settings show that this happened.
3. **Site and install mailers are one config.** The same transports, from address, reply-to, test send and status. Neither level has a feature the other lacks.
4. **The site's mail settings show which mailer is in use:** the site's own, or the install fallback together with its from address.

Which send uses which mailer:

- **Site-originated mail** (invites to that site, and the site's notifications such as publish and agent alerts) uses the site mailer if one is configured, otherwise the install mailer, under the from-address rule above.
- **Password reset** uses the mailer of the site of the domain the request was made on, otherwise the install mailer, under the same from-address rule. Today reset looks in the request's site file (`requestPasswordReset` in `server/services/auth.ts`), which for the one admin origin is site #1; a host-based choice needs host routing on the builder.
- If neither mailer exists, no mail is sent. An invite then returns the one-time link and `emailConfigured: false`. A reset gives the same response whether or not the account exists, and an operator can issue a link.
- `emailConfigured` is from PR #276, not yet on `main`.

This is the one exception to 0021's "no inheritance between site and install settings": the site mailer wins, and the install mailer is used only when the site has none.

## What changes from 0021

| 0021 said | Now | Why |
| --- | --- | --- |
| Install level includes "email delivery", one mailer for invites, resets and system mail. | Mail is per site. The install mailer is the fallback, with a default from address the operator sets. A site with no mailer sends through it, from the site's address when the transport allows, otherwise from the install default. | Spencer, 15 Dec 2026. The install is set up first. A site may never add its own mailer. |

## Consequences

- A site with its own mailer sends as that mailer.
- A site without one uses the install mailer: the site's from address when the transport allows it, otherwise the install default. A refused site address falls back to the install default, with reply-to set to the site's address, and the site's mail settings say so.
- The site's mail settings name the mailer in use, its own or the install fallback and that fallback's from address.
- With neither mailer, an invite still hands back the one-time link, and a reset does not reveal whether the account exists.

## Migration outline

One step, its own PR, on the operators' Global settings screen from [0035](0035-one-policy-path-and-one-account-per-person.md):

1. An install mailer in `install.db`, the same config a site mailer uses, including its default from address. Existing site mailers stay as they are. Sends follow the decision above. The site's mail settings show which mailer is in use, and when a send fell back because the transport refused the site's address.
