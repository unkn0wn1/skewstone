# 0022: Preview links: read-only draft links for people without a builder sign-in

- **Status:** Accepted (Spencer, 3 Dec 2026: "I will go with all of your recommendations!"). **Amended** 12 Dec 2026: D3 superseded by [0030](0030-preview-links-role-parity.md). **Amended** 17 Dec 2026: D1 withdrawn. A 43-character `/s/<secret>` is served on the builder host.
- **Date:** 2026-12-03
- **Touches:** [0007](0007-single-site-install.md) (Cloudflare Access in front of the builder), [0018](0018-agent-gateway.md) (tokens), [0030](0030-preview-links-role-parity.md), [15-security.md](../15-security.md#preview-links).

## Context

Every draft preview needed a builder sign-in, and the builder sits behind Cloudflare Access. A trustee, a comms lead
or a partner charity could only see a draft if they got an account or a screenshot (gap G12).

## Decision

A builder user can make a **preview link**: `https://<builder host>/s/<secret>`. It is read only and shows the draft as
the publish renderer will draw it.

- **D1: a separate hostname.** ~~Links are served from their own host with no Access in front. The builder host refuses `/s/`.~~ **Withdrawn 17 December 2026.** A 43-character `/s/<secret>` is served on the builder host. That request drops `Cookie`, `Authorization` and `Cf-Access-Jwt-Assertion`, and hides `Set-Cookie`. A shorter `/s/<slug>/` is a normal builder page.
- **D2: pinned.** Making a link seals the draft head, and the link stores those version ids. Later edits never show
  through an old link. The banner says when a newer draft exists.
- **D3: people only.** ~~Agent tokens and the assistant cannot make, list or end links.~~ **Superseded by [0030](0030-preview-links-role-parity.md):** any principal with the role may create, list and revoke through the same ops.
- **D4: 7 days by default, 30 at most.** A link also ends when it is revoked, when the page goes live (it then points
  at the live page), when the page is binned, when an agent change is published, discarded or undone, or when the
  person who made it is deactivated or loses the right. A password change does not end links: they belong to the
  draft, not to a session.
- **D5: who can share.** Whoever can edit the page (publisher and up). Agent changes: admins only, as their previews
  already were.
- **Off by default.** An admin turns it on in Settings, Security. `SITEBUILDER_PREVIEW_LINKS=0` switches it off
  whatever the setting says. A new link uses `SITEBUILDER_ORIGIN` unless `SITEBUILDER_PREVIEW_ORIGIN` is set.

Only the SHA-256 of the 32-byte secret is stored; the link is shown once. Views are counted and the first is audited.
No visitor addresses are stored.

## Amendment, 12 December 2026

D3 is withdrawn. Preview-link tools are ordinary registry ops authorized by role only ([ADR 0030](0030-preview-links-role-parity.md), [ADR 0005](0005-rollback-and-approval.md)).

## Consequences

- The builder host serves the link. A second DNS name is not required. `PREVIEW_HOST` only names the old preview server block, which can stay unused.
- Anyone who has a link can copy what it shows. The design limits how far and how long a link works; it cannot stop the
  person it was sent to from passing on what they saw.
- Embedded forms and videos are placeholders in a preview, and analytics never load, so a preview can't take a real
  donation or tell a third party about the draft.

## Amendment, 16 December 2026

"The builder sits behind Cloudflare Access" describes the install this was designed on. Access is optional ([ADR 0007](0007-single-site-install.md)). A preview host needs no Access policy either way.

## Amendment, 17 December 2026: the link belongs on the builder URL

D1 (a separate hostname) was the rule. Spencer, 17 December 2026: a preview link should use the builder's own URL. The secret in `/s/<secret>` is enough obfuscation. A second host, and a Tailscale name left in `SITEBUILDER_PREVIEW_ORIGIN` after the builder moved to a public address, is fallout, not the design to keep.

Not a second hostname. The nginx template serves a 43-character `/s/<secret>` on the builder host, and drops `Cookie`, `Authorization` and `Cf-Access-Jwt-Assertion` on that path, and hides `Set-Cookie`. A site slug is shorter, so `/s/<slug>/` stays a normal builder page. `SITEBUILDER_PREVIEW_ORIGIN`, when set, still decides the address written into a new link. Unset, the link uses `SITEBUILDER_ORIGIN`.
