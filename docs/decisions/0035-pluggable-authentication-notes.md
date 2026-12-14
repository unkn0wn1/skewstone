# 0035 companion: pluggable authentication (design notes only)

- **Status:** Design notes. Nothing is decided to build. Companion to [ADR 0035](0035-one-policy-path-and-one-account-per-person.md).
- **Date:** 2026-12-14
- **Scope:** how an external identity provider (Auth0, or generic OIDC or SAML) could slot into the model in 0035.

## Where it hooks in

Authentication and authorisation stay apart.

- **Authentication** turns a request into an identity. An external provider is a pluggable *authentication* step only. It ends in the same result as a password sign-in: an `identities` row, then an install session (the `sb_session` cookie). From there nothing downstream knows which way the person signed in.
- **Authorisation** is unchanged: `resolvePrincipal` and `authorise` in `server/services/policy/` (0035). The provider never supplies a role, an operator flag or a token. It supplies who the person is.
- The provider callback lives with the other auth transport routes (`server/api/v1/auth/**`, on the allowlist in `server/api/v1/ALLOWLIST.md`). It calls core to link or create the identity and open the session, then follows the same sign-in redirect as decision 3 of 0035 (a site the person belongs to, preferring the current domain's site, or the "no sites yet" message).

## How external identities map to Skewstone identities

Store the link in a new install table, `identity_links (identity_id, provider, subject, email_at_link, linked_at)`, with `provider` plus `subject` unique. The stable key is the provider's subject, never the email.

Sign-in by a provider, in order:

1. A link exists for `(provider, subject)`: sign in as that identity.
2. No link, and the email matches an **invited** identity (an operator added them, and they have not signed in yet): the link is made only if the provider asserts a verified email **and** the person proves they hold the invite, for example by opening the invite link first (which stores a short-lived proof in the browser session). Linking by verified email alone is an account takeover: anyone who controls an email at a loose provider, or a SAML assertion without a verified-email check, could sign in as that person.
3. No link, and the email matches an **active** identity that has no link to this provider: do not link silently. The person signs in locally once and links the provider from My account. An operator may also link them.
4. No link and no match: the **operator-only creation rule** applies. An unknown person is not created. The sign-in ends with a message asking an operator to add them.
5. **Just-in-time creation** is not part of this flow. It would create an identity with no operator action, against the operator-only rule, so it is only an open question below.
6. An identity that is deactivated locally stays refused, whatever the provider says.

Site memberships are never taken from the provider. An operator adds people to sites with the two-column picker, as in 0035. Group or role claims from the provider are ignored, or at most shown as information.

## What stays local

- **Roles** per site (`memberships`).
- **The operator flag**, and the last-operator rule.
- **Tokens.** They act as the owner and follow the owner's rights. Disabling the local account or removing access stops them, even while the provider session is valid.
- **Deactivation and the audit log** stay in Skewstone.
- **Local password sign-in** can stay on as a fallback for operators (a break-glass account), so a provider outage cannot lock the install out. Operators decide whether it is allowed for everyone else.

## Invites and password reset with an external provider on

- **Invites:** an operator adds the person (identity with status `invited`, sites and levels) as today. The invite mail or link tells them to sign in with the provider and carries the invite proof. No password is set. The first provider sign-in links the invited identity (step 2 above) and activates it. The invite link can stay as an alternative if local passwords are allowed.
- **Password reset:** if passwords are off for that person, the reset page still gives the same answer to everyone (0035 decision 7), and does not say whether the account exists or uses a provider. The login page can show one general note, "If your organisation uses single sign-on, sign in there", to everybody. If local passwords stay allowed, reset works as in 0035 decision 7 (the mailer of the domain, else the global mailer).
- **2FA** is the provider's when it is used, so the provider's own strength matters and should be required by the operator's configuration. Local 2FA applies to local password sign-in only.
- The provider callback must be on the one admin origin, because the session cookie is host-only.

## Where it would live

External sign-in is an install-level concern, because an identity is install-level. It is an operator setting in Global settings, not a site setting. Plugins are per site today (ADR 0021 decision 3), so an "identity provider plugin" would need an install-level extension point that does not exist yet. That is a separate decision.

## Open questions if this is built

1. Should a person who signs in with a provider be allowed to keep a local password at all?
2. Should JIT creation ever be allowed? It conflicts with the operator-only creation rule, so the default answer is no.
3. One provider per install, or several at once (for example Auth0 and Google)?
4. Should install-level extensions exist for this, or should providers be built into core?
