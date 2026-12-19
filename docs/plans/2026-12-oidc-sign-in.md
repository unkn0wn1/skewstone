# Plan: company sign-in with OpenID Connect

**Status:** built. PR 1 saved providers, PR 2 opened the sign-in flow, PR 3 enforces required domains, JIT and invite-by-SSO.
**Date:** 20 Dec 2026.
**Repo:** `/www/skewstone`. Evidence is `origin/main` at `81517bd6` (Global area, people, install mailer, OAuth connectors). The working tree on this machine was 18 commits behind that when the plan was written. Branch from `origin/main`.
**Decisions already made:** multisite is the default. `install.db` holds people, memberships, sessions and `agent_tokens`. Each site has its own database. There is no approval step. Skewstone stays its own OAuth authorization server for AI connectors. Company SSO is generic OpenID Connect for people signing in to the builder. Auth0 is never required. SAML is out of scope. The provider does not grant a role ([ADR 0043](../../docs/decisions/0043-access-roles-and-tokens.md)). Sign-in itself is browser-only. Provider configuration is an operator action in the GUI and in MCP.

Follows the roadmap line "Sign in with OpenID Connect" (`docs/09-roadmap.md:86`). The 0035 companion notes are design notes, not a decision (`docs/decisions/0043-access-roles-and-tokens.md:19`, `docs/decisions/0035-pluggable-authentication-notes.md:1-3`). This plan uses those notes where they still fit, and argues where they do not.

## Problem

A company that already has Google Workspace, Microsoft Entra, Okta, Keycloak, Authentik, or Auth0 as one more generic provider cannot use that identity to open the builder. Every person gets a Skewstone password. The login page is email and password only (`app/pages/login.vue:136-143`). Password sign-in reads `identities` in `install.db` (`server/services/multisite/install-sessions.ts:19-26`, `server/services/sign-in.ts:33-41`). There is no second door.

The product already decided the later shape in one sentence: a generic OpenID Connect login, the provider vouches for who the person is, Skewstone still decides the role on each site (`docs/09-roadmap.md:86`). Connector OAuth is a different feature. Skewstone is the authorization server there (`docs/plans/2026-12-oauth-connectors.md:6`, `docs/decisions/0018-agent-gateway.md:200`). Company SSO must not turn Skewstone into a client of Auth0, and must not make the identity provider the MCP authorization server. The 0035 notes describe that second design (`docs/decisions/0035-pluggable-authentication-notes.md:49-57`). Connector OAuth already rejected it.

People who install Skewstone themselves need this. A small install with one operator and a password stays valid. A company install should be able to point at its own issuer.

## Current state

### Sign-in, session, TOTP, invite, reset

- Login is `POST /api/v1/auth/login` (`server/api/v1/auth/login.post.ts:19-42`). The password check does not open a session. When TOTP is on, the reply is a challenge (`server/services/two-factor.ts:189-197`). The session cookie is set only after the code (`server/api/v1/auth/login/totp.post.ts:14-26`, `server/services/sign-in.ts:43-53`).
- The cookie is `sb_session`, `HttpOnly`, `Secure`, `SameSite=Strict`, host-only (`server/services/sign-in.ts:53`, `docs/15-security.md:20`). Sessions live in `install.db` (`server/db/install-migrations.ts:50-56`, `server/services/multisite/install-sessions.ts:28-32`). Idle 12 hours, absolute 14 days (`docs/15-security.md:20`).
- After login, `app/pages/login.vue` follows `?next=` only through `safeNext`: one leading slash, not `//` or `/\` (`app/utils/safe-next.ts:1-3`, `app/pages/login.vue:82`, `:116`). Unsigned-in builder paths go to `/login?next=` (`app/middleware/auth.global.ts:17`, `:25`).
- A person with no site is signed in and sent to `/no-sites` (`app/middleware/auth.global.ts:26-29`, `server/services/multisite/identity-session.ts:16-27`, `app/pages/no-sites.vue:1-13`).
- TOTP is optional, stored encrypted on `identities.totp` (`server/db/install-migrations.ts:146-149`, `server/services/two-factor.ts:1`, `docs/15-security.md:19`). Demo mode never asks for a code (`server/api/v1/auth/login.post.ts:38-40`).
- An invite is a one-time token in `install.db`. Accepting it sets a name and a password and switches the identity to `active` (`server/services/multisite/invites.ts:1-2`, `:114-123`). The invite page asks for a password (`app/pages/invite.vue:40-47`). The token stays in the URL fragment (`app/pages/invite.vue:2`, `:10`).
- Password reset routes exist (`server/api/v1/auth/password/reset-request.post.ts:7-12`, `server/api/v1/auth/password/reset.post.ts:5-8`). The request always answers the same way. The builder still has no reset page (`docs/decisions/0045-mail.md:11`). `requestPasswordReset` still looks up the site stub (`server/services/auth.ts:150-152`).
- Deactivating an account ends every session and pauses every token (`server/services/people.ts:183-189`, `server/services/ops/people/deactivate_account.ts:1`).
- `/login` is not copied under `/s/:site` (`nuxt.config.ts:26`). Short addresses treat `auth/login`, `auth/logout`, `auth/invite` and `auth/password` as site-free (`server/services/multisite/short-address.ts:19`). The Google mail returns are site-free too (`short-address.ts:19`). The client already treats `/auth/login` as install-wide (`app/utils/site-scope.ts:5`).

### Connector OAuth, which this feature must leave alone

Authorize without a session redirects to `/login?next=/oauth/consent/<id>` (`server/services/oauth/http.ts:126-127`). Consent reads the builder session cookie (`server/services/oauth/http.ts:80-83`, `:171-175`). After a person is signed in, consent does not care how they signed in. SSO therefore works for ChatGPT, claude.ai and Grok with no change to the consent page (`app/pages/oauth/consent/[id].vue`), provided the OIDC callback opens the same `sb_session` cookie.

Skewstone does not publish `/.well-known/openid-configuration` as an authorization server (`docs/plans/2026-12-oauth-connectors.md:166`). This feature is Skewstone as a relying party. It fetches someone else's discovery document. It does not start advertising OIDC scopes on the MCP door.

### Global, install secrets, pinned tokens

Global exists: Sites, System, Backups, People, Tokens, Mail (`app/utils/global-areas.ts:10-16`, `app/pages/global/mail.vue`). Operator screens use `capabilities.can('system.read')` (`app/pages/global/mail.vue:18`, `:29`). Install mail stores non-secret fields in `install_settings` and ciphertext in `install_secrets`, AES-256-GCM with `SITEBUILDER_SECRET_KEY` (`server/db/install-migrations.ts:312-320`, `server/repos/install-secrets.ts:1-18`, `server/services/install-mail.ts:21-27`, `:63-74`). The mail callback is a signed state because `SameSite=Strict` may omit the session cookie on the return from Google (`server/api/v1/install/mail/google/callback.get.ts:5-6`).

`update_install_mail` is `system.read` plus `operator_only`, and a token with `site_ids` set is refused (`server/services/ops/install/update_install_mail.ts:21-29`, `server/services/token-pin.ts:36-38`). Reads of the mailer are pinned the same way (`server/services/ops/install/get_install_mail.ts:11-19`). Policy is the only reader of the operator flag (`server/services/policy/authorise.ts:22-25`).

### What is not built

No OIDC provider table, no identity link, no login button, no `/global` Sign-in screen. `jose` is already a dependency, used for Cloudflare Access JWTs (`package.json` `jose` `^6.2.17`, `server/services/access.ts:3`). xAI already fetches an OpenID discovery document for a device-code client (`server/services/xai-oauth.ts:10-14`). That is the assistant's API credential, not builder sign-in (`docs/decisions/0016-xai-oauth.md:8`). Outbound fetches of addresses someone typed already go through `net-guard` (`server/services/net-guard.ts:1-4`, `:57-77`).

## Scope

In:

- One or more OpenID Connect providers, configured at Global, Sign-in.
- Authorization code with PKCE, `state` and `nonce`. ID token checks. Linking by `(issuer, subject)`.
- Login buttons. Invite accept by signing in with the provider. Optional just-in-time accounts, default off.
- Password remains the default. An operator may require SSO for an email domain. Operators keep a password path.
- Provider configuration as GUI and MCP operations. Sign-in stays a browser flow.
- Docs, including Google Workspace, Entra and Keycloak examples with placeholder hosts.

Out:

- SAML.
- Auth0, or any hosted provider, as a requirement.
- Making the identity provider the MCP authorization server. Connector OAuth stays as built.
- Group or role claims from the provider. ADR 0043.
- Back-channel or front-channel logout in this work. Recommended later.
- Magic links.
- An approval or sign-off gate.
- Changing how `/api/v1` or `/agent` authorize after the session exists.

## Recommended defaults, evaluated

The brief listed eight defaults. Most hold. Three need a tighter rule, or the takeover notes in 0035 become real.

### 1. Install-wide configuration at Global, Sign-in

**Keep, with one tightening.** Operator only. A token with `site_ids` set cannot read or change it, the same rule as the install mailer (`update_install_mail.ts:29`, `token-pin.ts:36-38`).

Each provider: display name, issuer URL, client id, client secret (encrypted in `install_secrets`), scopes, allowed email domains, whether it may create accounts, enabled or disabled.

**Tighten:** allowed email domains are required, at least one. An empty list meaning "any email this issuer asserts" is the account-takeover case in the 0035 notes (`0035-pluggable-authentication-notes.md:22`). Company SSO always has a domain. A hobby Keycloak can list `localhost` users' domain if that is really what the operator wants. Discovery is `GET {issuer}/.well-known/openid-configuration`. The document's `issuer` must equal the configured issuer.

**Several providers:** yes. A company can keep Google Workspace and a contractor Okta. The login page shows one button per enabled provider.

**Do not** put this on a site's Settings. An identity is install-level (`docs/decisions/0035-one-policy-path-and-one-account-per-person.md:32`).

### 2. Authorization code, PKCE, library, token checks

**Keep.** Authorization code with PKCE S256, `state` and `nonce`. Validate the ID token signature against the issuer JWKS. Check `iss`, `aud` (the client id), `exp`, `iat`, and `nonce`. Clock skew: 60 seconds.

**Library.** Do not hand-roll JWT checks. Evaluate:

| Library | Fit |
| --- | --- |
| `jose` | Already in the tree for Access (`access.ts:3`). Verifies a JWT against a JWKS. It does not do discovery, PKCE, `state`, `nonce`, or the token POST. Using it alone means writing the rest. |
| `oauth4webapi` | The low-level OAuth 2 / OIDC pieces. Correct, and more surface than this feature needs to own. |
| `openid-client` | Relying-party library on top of `oauth4webapi` and `jose`. Discovery, PKCE, token exchange, ID token validation. This is the one to add. |

Pin a current `openid-client` that supports Node 24 (`docs-site/guide/getting-started.md:9`). Discovery, token and JWKS fetches go through `net-guard` in production: https, no credentials in the URL, no private or loopback address (`net-guard.ts:57-77`). Tests inject a fake issuer. A local Keycloak in Docker is a private address, so the manual checklist needs a development exception: `SITEBUILDER_OIDC_ALLOW_PRIVATE=1`, refused when demo mode is on, documented as a development switch, default off. Do not add a GUI checkbox that turns SSRF protection off.

Confidential client: send the client secret on the token POST (`client_secret_post` or `client_secret_basic`, whichever discovery lists). PKCE stays on. Do not request `offline_access`. Do not store the provider's access token or refresh token. After the ID token is checked, Skewstone opens its own session and forgets the provider tokens.

**Email.** Default: require `email` and `email_verified` true, and require the domain to be on that provider's allowed list. Microsoft Entra often omits `email` unless the optional claim is added, and often omits `email_verified`. Per provider, a flag "trust email for allowed domains" (default off) accepts an email in an allowed domain when `email_verified` is missing. It never accepts an email outside the allowed domains, and it never treats `email_verified: false` as verified. The Entra example in the operator guide says to add the optional `email` claim, so the flag stays off for a normal tenant.

Do not fall back from a missing `email` to `preferred_username` unless that flag is on and the value is an email in an allowed domain.

**Who may vouch for a domain.** An allowed-domain list does not help when the provider lets a stranger put that domain in `email`. Two known cases, both refused:

- **Entra multi-tenant issuers.** `https://login.microsoftonline.com/common/v2.0`, `/organizations/` and `/consumers/` accept tokens from any tenant, and another tenant's admin can set any email ("nOAuth"). Saving a provider refuses those issuers. The issuer must name one tenant, and the ID token's `tid` must equal it. The Entra trust flag above is only offered for a single-tenant issuer.
- **Google consumer accounts on a work address.** A personal Google account can be made with `bob@company.com` and Google marks it verified. It outlives Bob's mailbox when he leaves. For the Google issuer, require the `hd` claim and require it to be one of the allowed domains; `hd` is only set for Workspace accounts.

General rule for the provider form: a provider is either single-tenant by construction (Keycloak realm, Authentik, Okta org, an Entra tenant issuer) or names a required claim (`hd` for Google). Discovery that reveals a multi-tenant issuer is refused with a sentence that says why. Tests: a `/common` issuer is refused at save; a Google token without `hd`, or with `hd` outside the list, is refused; an Entra token whose `tid` differs is refused.

### 3. Linking

**Keep the key. Change the first-link rule from the 0035 notes. Keep JIT default off.**

Store `identity_links`: `identity_id`, `provider_id`, `issuer`, `subject`, `email_at_link`, `linked_at`. Unique `(issuer, subject)`. The stable key is the subject (`0035-pluggable-authentication-notes.md:17`). After the link exists, a changed email at the provider does not move the person to another identity, and does not rewrite `identities.email`. An operator changes email on the People screen if that is ever needed. Auto-updating email collides with the unique index (`install-migrations.ts:21`).

First sign-in, in order:

1. `(issuer, subject)` already linked: sign in as that identity. Deactivated: refuse (`0035-pluggable-authentication-notes.md:26`).
2. No link, verified email in an allowed domain, and that email is an existing identity (invited or active): create the link and sign in. An invited identity becomes `active` with no password. This is the company path: an admin invited `ada@example.org`, Ada clicks Sign in with the company provider.
3. No link, no matching identity, and this provider may create accounts: create an identity with no memberships, no operator flag, no password, status `active`. They see the existing no-sites screen (`identity-session.ts:16`, `no-sites.vue`). Default for "may create accounts" is off.
4. Otherwise refuse with a plain sentence: ask an operator to add you. Do not say whether the email exists.

**Why this disagrees with the 0035 notes.** Those notes refused to link an invited or active identity by verified email alone, and asked for invite-link proof first (`0035-pluggable-authentication-notes.md:22-23`). That rule is right for a provider that lets a stranger type any email. It is the wrong default once allowed domains are required and the email is verified (or the operator has turned on the Entra trust flag for those domains). Requiring the invite link as well means a person an admin already added still cannot use the login button. The invite link stays as a second path: opening it, then signing in with the provider, still works, and is required when the provider email does not match.

An identity may hold several links (Google and Okta). A second provider auto-links by the same email rule. If that email already belongs to a different identity, refuse.

The provider never writes a membership, a role, or the operator flag (ADR 0043, `0043-access-roles-and-tokens.md:19`). Ignore `groups` and `roles` claims.

**Invite by SSO.** Accepting an invite can be done by signing in with the provider. If the start request carries the invite token, the callback checks that the token is still usable and that the provider email equals the invited email, then consumes the invite. If the person uses the login button with no invite token, rule 2 above still activates an invited identity whose email matches. Password accept stays for domains that still allow passwords (`invites.ts:114-123`).

### 4. Password, required SSO, break-glass, TOTP

**Password stays available by default. Keep.**

**Require SSO for an email domain:** an operator may list domains. A person whose email is in that list cannot use password sign-in, invite-password accept, or password reset. Reset still returns the same sentence whether or not the account exists (`reset-request.post.ts:7-12`). Login for that email says to use the company sign-in, and does not say whether the account exists. The login page can show the provider buttons to everybody.

**Break-glass:** operators keep password sign-in even when their email is in a required-SSO domain. Otherwise an IdP outage locks the install. Document that at least one operator must keep a password they still know. Do not invent a second operator account type.

**TOTP: skip Skewstone TOTP on an SSO session.** The IdP's MFA is the second factor (`0035-pluggable-authentication-notes.md:42`). Asking for a Skewstone code after Google or Entra trains people to ignore one of the two prompts, and a person who only uses SSO may never have enrolled TOTP. Password sign-in still asks for TOTP when it is on (`login.post.ts:38-40`). Your account can still enrol TOTP; it applies to the password path. If the maintainer wants defence in depth, keep TOTP after SSO; that is the alternative, and it fights the reason to turn SSO on.

A person whose domain requires SSO and who is not an operator has no password path, so Skewstone TOTP never runs for them. That is intended.

### 5. Sessions and logout

**Keep.** After OIDC, open the same install session as password sign-in (`sign-in.ts:43-53`). Deactivating a person ends sessions as today (`people.ts:187-188`).

**Back-channel and front-channel logout: later.** Local deactivate and Sign out already stop the builder. Ending the IdP session, or accepting an IdP logout token, is a second protocol with its own mix-up and CSRF cases. Recommend later, as the brief does.

Record `via: oidc` and the provider id on the `auth.login` audit row. Do not store the ID token.

### 6. MCP and OAuth connectors

**Confirmed, no consent change.** Authorize sends an unsigned-in browser to `/login?next=/oauth/consent/…` (`oauth/http.ts:126-127`). Consent loads the person from `sb_session` (`oauth/http.ts:80-83`, `:171-175`). The consent page shows that person (`app/pages/oauth/consent/[id].vue:29`). An SSO session is that same cookie, so ChatGPT, claude.ai and Grok keep working. Do not add OIDC scopes to Skewstone's own authorization-server metadata.

### 7. Multisite callback path

**Keep.** One callback on the builder origin: `/api/v1/auth/oidc/callback`. `SITEBUILDER_ORIGIN` is the builder origin (`gmail.ts:51-52`). The redirect URI registered at the IdP is that origin plus this path. It must join `SITE_FREE` in `short-address.ts:19`, with start and the public provider list, the same way the mail callbacks did. With several sites, an unauthenticated callback that is not site-free is a 401 (`short-address.ts:97-101`).

`SameSite=Strict` means the callback request will not carry `sb_session`. That is fine: the person is not signed in yet. Store `state`, `nonce` and the PKCE verifier in `install.db`, keyed by `state`, not in a Strict cookie. The mail callback already treats a missing session as normal (`install/mail/google/callback.get.ts:5-6`). Setting `sb_session` on the callback response is allowed; Strict limits sending, not setting.

Also add `auth/oidc` to the client `GLOBAL_API` pattern (`site-scope.ts:5`) if the login page calls those paths through `api()`. A top-level navigation to start does not need that.

### 8. GUI and MCP

**Keep.** Provider configuration is operator-only MCP tools as well as the Global screen. Sign-in start and callback are browser HTTP, on the `auth/**` allowlist (`server/api/v1/ALLOWLIST.md:9`), not registry operations. A token cannot complete a person's browser sign-in.

## Design

### Screens

**Global, Sign-in** at `/global/sign-in`. Add the row to `GLOBAL_AREAS` (`global-areas.ts:10-16`). Operator only, same refusal sentence as Mail (`mail.vue:29`).

The screen lists providers: display name, issuer, client id, allowed domains, create-accounts on or off, enabled. Add, edit, disable, delete. The secret is write-only; the screen says whether one is stored. A Test button runs discovery and reports the issuer and the authorization endpoint host. It does not sign anyone in.

Below the list: domains that must use SSO, and a line that operators can still use a password.

Show the callback URL the operator must register at the IdP: `{SITEBUILDER_ORIGIN}/api/v1/auth/oidc/callback`. If `SITEBUILDER_ORIGIN` is unset, say so. Do not take the callback host from the `Host` header.

**Login.** One button per enabled provider, labelled with the display name. Password form stays, unless the typed email is in a required-SSO domain and the person is not using the operator break-glass path. The page does not know who is an operator before sign-in, so the password form stays visible; the server refuses a non-operator in a required domain.

**Invite.** When at least one provider is enabled, the invite page offers those buttons as well as the password form, unless the invited email's domain requires SSO. Then the password form is hidden and the buttons remain.

### Storage, install migration `0011`

`oidc_providers`: id, display name, issuer, client id, scopes, allowed domains (JSON), create accounts, trust email for allowed domains, enabled, created at, updated at.

`identity_links`: as above. Foreign key to `identities` and to `oidc_providers`.

`oidc_transactions`: state (unguessable), provider id, nonce, PKCE verifier, `next` path, optional invite token hash, SHA-256 of the browser binder, created at, expires at (10 minutes). Single use.

Install settings: `oidc.required_domains` JSON list.

`install_secrets` name: `oidc:<provider id>:client_secret`.

Discovery cache: in memory, keyed by issuer, a few minutes. One process.

### Flow

1. Browser opens `GET /api/v1/auth/oidc/start?provider=<id>&next=<path>`. Rate-limit by IP. `next` is stored only if `safeNext` accepts it. Create the transaction, set `sb_oidc_tx` to a random binder, store only the binder's SHA-256. Redirect to the provider authorization endpoint with `code`, PKCE S256, `state`, `nonce`, `scope` (default `openid email profile`), `redirect_uri`.
2. Provider redirects to the callback with `code` and `state`, or `error`.
3. Look up `state`. Missing, expired or reused: redirect to `/login` with a plain error. Do not say which check failed in detail that helps an attacker.
4. Token POST with the verifier and the client secret. Validate the ID token. Apply the linking rules. Open the session with the existing `openSession`. Redirect to stored `next`, else the person's home, else `/no-sites`.
5. Consume the transaction in the same write as the session.

Start and callback are GET navigations. They are not subject to the `/api/v1` Origin check, which applies to writes (`server/middleware/api-auth.ts:32-37`). CSRF on the callback is `state` plus the server-side transaction, plus a `SameSite=Lax` binder cookie whose hash is stored on that transaction, not Origin. The session cookie stays Strict; Lax is required so the IdP redirect still sends the binder.

### Operations

All `system.read` + `operator_only`, and `assertUnpinned`, matching install mail.

| Tool | Effect |
| --- | --- |
| `list_oidc_providers` | Read. No secrets. Includes required-SSO domains and the callback URL. |
| `create_oidc_provider` | Write. Runs discovery. Stores the secret. |
| `update_oidc_provider` | Write. Secret omitted means keep. |
| `delete_oidc_provider` | Write. Refused while links exist; disable instead. Or delete links and keep the people. Recommend: disable is the safe action; delete is allowed and removes links. People keep their Skewstone accounts. |
| `set_oidc_required_domains` | Write. The domain list that cannot use a password. |

A pinned token is refused with "This token is limited to named sites." (`token-pin.ts:9`).

### Demo

Public demo: no Sign-in screen writes, no provider buttons, start and callback answer 404. Demo mode already locks secrets (`auth.ts:244`) and TOTP (`two-factor.ts:117`). The published demo password stays the only login (`login.vue:137`, ADR 0049).

### Rights

| Action | Who | Pinned token |
| --- | --- | --- |
| List, create, update, delete providers; set required domains | Operator | Refused |
| See login buttons | Anyone who can open `/login` | Not a token action |
| Start and finish OIDC sign-in | Browser, no session required | Not a token action |
| Password sign-in | Anyone whose domain is not required-SSO, plus operators | Not a token action |
| Consent to an AI app | Signed-in person, as today | Unchanged |

No new role. Policy does not learn about issuers. Linking is authentication, then the existing session and membership checks.

## Security

| Threat | What we do |
| --- | --- |
| Account takeover via unverified email, or a provider that lets users set any email | Required allowed domains. Default require `email_verified`. Trust flag never applies outside those domains. Empty domain list refused. |
| Linking the wrong person | After the first link, `(issuer, subject)` wins. Email match only inside that provider's domains. A match to a different identity is refused. |
| Open redirect via `next=` | Store only a `safeNext` path (`safe-next.ts:2-3`). Callback redirects only to that path or to the person's home. |
| CSRF on the callback | Unguessable `state`, server-side transaction, single use, 10 minutes. PKCE binds the code. A random binder is set as `sb_oidc_tx` (`HttpOnly`, `SameSite=Lax`, path of the callback) and only its SHA-256 is stored. The callback refuses a missing or mismatched binder, then clears the cookie. |
| Issuer mix-up with several providers | Transaction names the provider. ID token `iss` must equal that provider's issuer. `aud` must equal that provider's client id. A token from provider A cannot finish a transaction started for provider B. |
| Clock skew | 60 seconds on `exp` and `iat`. |
| Secret handling | Client secret write-only, encrypted in `install_secrets`. Never logged, never returned by list, never put in audit details. `SITEBUILDER_SECRET_KEY` required to save a provider. |
| SSRF through issuer URL | `net-guard` on discovery, token and JWKS. Private addresses refused unless the development switch is on. |
| Stolen ID token | Used once, on the server, then discarded. Session is the Skewstone cookie. |
| Login CSRF / session fixation | New session id on success, same as password `openSession`. |
| Required-SSO bypass | Password login, invite password, and reset refuse a non-operator in a required domain. Same public wording as a failed login where that matters. |
| Demo as an open relying party | Start, callback and config writes refused in demo mode. |
| Audit | `auth.login` with `via: oidc` and provider id. `auth.oidc_failed` with provider id and a reason class, not the token. Provider create, update, delete, required domains. Never the secret, the code, the verifier, or the ID token. Channel stays `gui` for the browser. ADR 0038's `oauth` channel is for connector credentials, not this. |

Cloudflare Access, when configured, still sits in front of the builder (`00.access.ts:21-24`). The OIDC callback is a browser request on the builder host, so Access must already have let the person through, or Access is off. Do not add the OIDC callback to the agent Access bypass. That bypass is for connectors (`00.access.ts:10-16`).

Builder CSP `form-action` currently allows `'self'` and `https://accounts.google.com` (`server/utils/builder-csp.ts:6`). Start should be a top-level GET navigation, which CSP does not treat as a form submit. If a later change POSTs to the IdP, `form-action` has to list that issuer. Prefer GET.

## Files by layer

New work follows `edit_site_part`. Provider config handlers call `invoke()`. Sign-in start and callback stay on the `auth/**` allowlist and call the OIDC service, the same way login calls `openSession`. They do not call `can()`. Pages do not call `api()`. Composables do.

**PR 1 — provider config, storage, discovery**

| Layer | Files |
| --- | --- |
| Handler | `server/api/v1/install/oidc.get.ts`, `oidc.post.ts`, `oidc/[id].patch.ts`, `oidc/[id].delete.ts`, `oidc/required-domains.patch.ts`, `oidc/test.post.ts`. Each is a thin `invoke`. |
| Operation | `server/services/ops/install/list_oidc_providers.ts`, `create_oidc_provider.ts`, `update_oidc_provider.ts`, `delete_oidc_provider.ts`, `set_oidc_required_domains.ts`, `test_oidc_provider.ts`. Register them. |
| Repo | `server/repos/oidc-providers.ts`. Migration `0011` in `server/db/install-migrations.ts`. Secrets through `server/repos/install-secrets.ts`. |
| Service | `server/services/oidc/discovery.ts`. Fetch through `net-guard`. No permission checks. |
| Policy | `operator_only` on each operation. Pin check in the operation, as mail does. |
| Composable | `app/composables/useOidcProviders.ts`. |
| Page | `app/pages/global/sign-in.vue`. `app/utils/global-areas.ts`. |

**PR 2 — sign-in flow, linking, login button**

| Layer | Files |
| --- | --- |
| Handler | `server/api/v1/auth/oidc/providers.get.ts`, `start.get.ts`, `callback.get.ts`. Allowlist already covers `auth/**`. |
| Service | `server/services/oidc/start.ts`, `callback.ts`, `link.ts`. Calls `openSession`. |
| Repo | `server/repos/identity-links.ts`, `oidc-transactions.ts`. |
| Routing | `SITE_FREE` in `short-address.ts`. `GLOBAL_API` in `site-scope.ts` if needed. |
| Composable | `app/composables/useOidcLogin.ts` for the public provider list. Login submit for password stays in `useSession`. |
| Page | `app/pages/login.vue` buttons. Callback is a server redirect, not a Vue page. |

**PR 3 — domain enforcement, JIT, invite-by-SSO, docs**

| Layer | Files |
| --- | --- |
| Service | Password login, invite accept, and reset consult required domains. JIT create in `link.ts`. Invite token on the transaction. |
| Page | `app/pages/invite.vue` provider buttons. |
| Docs | listed below. |

## Acceptance criteria

- An operator adds a provider at `/global/sign-in`. A site admin cannot. A pinned operator token cannot.
- The login page shows a button per enabled provider. Password still works when no domain is required.
- A successful callback sets `sb_session` and lands on `next`, or home, or `/no-sites`.
- `(issuer, subject)` signs in the linked person even if the provider email changed.
- First sign-in links by verified email only inside an allowed domain. An email outside the list is refused.
- JIT off: unknown email is refused and no identity is created. JIT on: identity with no sites, `/no-sites`.
- The provider does not grant a role, a membership, or the operator flag.
- An invited person can accept by signing in with the provider.
- Required-SSO domain: a non-operator cannot use a password or reset. An operator can. Reset's public sentence does not change.
- SSO sign-in does not ask for Skewstone TOTP. Password sign-in still does, when TOTP is on.
- Deactivate still ends the session.
- Connector consent after SSO login works with no consent-page change.
- With two sites, the callback is not a 401 for want of a site.
- Demo mode shows no provider buttons and refuses config writes.
- GUI and MCP use the same config operations. The page does not decide from `isOperator`.

## Tests

Targeted vitest, then the pre-push `npm run typecheck` and `npm test`. Fake issuer in process. No network.

- Discovery: `issuer` mismatch refused. Private issuer refused without the development switch.
- ID token: bad signature, wrong `aud`, wrong `iss`, expired, wrong `nonce`, reused `state`. Clock skew of 30 seconds accepted, 2 minutes refused.
- PKCE: token POST sends the verifier. A stolen code without the verifier fails.
- Linking: existing link wins over a new email. First link by verified email in domain. Unverified email refused. Domain miss refused. Deactivated refused. JIT off creates nothing. JIT on creates a person with no memberships.
- Mix-up: transaction for provider A, token from provider B, refused.
- `next=https://evil.example` and `next=//evil` ignored.
- Password refused for a non-operator in a required domain. Operator password accepted. Reset request still returns the same JSON.
- TOTP challenge not returned after OIDC. Still returned after password when TOTP is on.
- `SITE_FREE`: two sites, unauthenticated callback is not 401.
- Pinned token: `create_oidc_provider` refused.
- Demo: start is 404.
- Consent: after an OIDC session fixture, `GET /oauth/transactions/<id>` returns the person. No change to consent rules.
- Audit rows contain no client secret and no ID token.

## Manual test checklist

Against Keycloak or Authentik in Docker, with `SITEBUILDER_OIDC_ALLOW_PRIVATE=1` and `SITEBUILDER_ORIGIN` set to the builder origin the IdP can redirect to.

1. Create a realm or application. Confidential client. Redirect URI `{origin}/api/v1/auth/oidc/callback`. Note issuer, client id, client secret.
2. Global, Sign-in: add the provider, allowed domain of a test user, Test discovery succeeds.
3. Create that person in Global, People, on one site. Sign out. Sign in with the provider button. Land on that site.
4. Sign in again. Same person. Change the email at the IdP. Sign in again. Still the same Skewstone person.
5. Unknown email, JIT off: refused. JIT on: `/no-sites`.
6. Invite a new email. Open the invite. Use the provider button. Account becomes active. No password required.
7. Require SSO for that domain. Password fails for the non-operator. Operator password still works.
8. Turn on Skewstone TOTP for a password user. Password asks for the code. SSO for a linked user does not.
9. From ChatGPT or a local MCP OAuth client, start connect, sign in with the provider, consent, call a tool.
10. Two sites: repeat step 3. Callback succeeds.
11. Stop the IdP. Operator password still opens Global.
12. Disable the provider. Button gone. Existing session still works until it expires or the person signs out.

Repeat the discovery and login steps once against a Google Workspace test tenant and once against an Entra app registration, if those tenants are available. The committed guide uses placeholder hosts only.

## Docs and changelog

Each PR updates the docs it changes.

- `docs/15-security.md`: OIDC sign-in, linking, required domains, TOTP skip, secrets.
- `docs/04-gui.md` and `docs/16-operations.md`: Global, Sign-in. Operators keep a password.
- `docs-site/guide/sign-in.md` (new): operator steps. Callback URL shape `https://<builder>/api/v1/auth/oidc/callback`. Examples for Google Workspace, Microsoft Entra, and Keycloak, with `<builder>`, `<tenant>`, `<realm>`. No hostname from a real deployment. Entra: add the optional `email` claim. Google: issuer `https://accounts.google.com`. Keycloak: issuer `https://<keycloak>/realms/<realm>`.
- `docs-site/guide/getting-started.md` and `docs-site/index.md`: link the new guide.
- `docs-site/guide/two-factor.md`: TOTP applies to password sign-in. SSO uses the provider's MFA.
- `docs-site/guide/connect-ai.md`: one sentence that company sign-in is the same builder session the consent page uses.
- `docs/09-roadmap.md`: mark the line built in the last PR.
- ADR: a short new record, or an amendment, that company SSO is built as a relying party, and that the 0035 notes' MCP-authorization-server sketch is not this feature. Do not rewrite the notes into the connector design.
- `npm run agent-docs` and `npx tsx scripts/docs-site-gen.ts` when the new tools ship.
- One changelog fragment per PR, `changes/unreleased/<slug>.md`, one bullet, plain sentences.

## Risks

- **Empty allowed domains.** First-link by email becomes takeover. The create form requires a domain. The test is the gate.
- **Entra without `email`.** Sign-in fails until the optional claim is added, or the trust flag is on. The guide says so. Do not silently use `preferred_username`.
- **`SameSite=Strict`.** Storing PKCE in a Strict cookie drops it on the callback. The transaction table is the gate. The binder cookie is Lax, scoped to the callback path, so the IdP return still carries it and another site cannot complete the login.
- **`SITE_FREE` forgotten.** Two-site install, callback 401. The two-site test is the gate.
- **Private IdP and `net-guard`.** Production stays closed. The development switch is off by default and refused in demo.
- **Required SSO with no operator password.** Document break-glass. Do not let the last operator turn off their own password path without a remaining operator who can still use a password. Recommend: refuse a required-domain list that covers every operator email unless at least one operator still has a password hash. That is a lockout check, not an approval gate.
- **Silent link of an active password account.** A verified company email takes over that Skewstone account, which is the intended company behaviour. A stolen IdP account is then a stolen builder account. Allowed domains and IdP MFA are the controls.
- **CSP `form-action`.** Keep start as a GET navigation.
- **Connector metadata.** Do not add `openid` to Skewstone's authorization server. ChatGPT would then expect an ID token from Skewstone.

## Size

| PR | Size | Notes |
| --- | --- | --- |
| 1 Provider config, storage, discovery | M | Screen, secrets, discovery, MCP tools. A few days. |
| 2 Sign-in flow, linking, login button | L | Protocol, linking, session, SITE_FREE. About a week. The security review is this PR. |
| 3 Domain enforcement, JIT, invite-by-SSO, docs | M | Login, invite, reset, guide, manual checklist. A few days. Depends on PR 2. |

## PR split

Ship in order. Each is deployable. PR 1 can merge with no login button: operators can save a provider before anyone can use it.

1. **Provider config.** Tables, secrets, discovery, Global Sign-in, MCP tools. No sign-in yet.
2. **Sign-in flow.** Start, callback, linking, login buttons, session. JIT stays off. Password rules unchanged.
3. **Enforcement and docs.** Required domains, JIT switch, invite-by-SSO, operator guide, roadmap.

Copy this file into the first PR as `docs/plans/2026-12-oidc-sign-in.md`.

## Decided (20 Dec 2026)

Spencer accepted every recommendation below. In particular: link straight away on a verified email in an allowed domain; skip Skewstone TOTP after SSO; JIT is a per-provider switch, off by default; required-SSO domains ship in PR 3. Multi-tenant issuers are refused and Google requires `hd` (see "Who may vouch for a domain").

Dev server, if needed: port 3108. Never 3000.

## Decisions the maintainer must make

Each has a recommendation. A "yes, go with your defaults" is enough to start PR 1.

### 1. Must every provider list at least one allowed email domain?

**Recommendation.** Yes. Refuse an empty list.

**Why.** First-link by email is only safe inside domains the operator named. The 0035 notes' takeover case is a provider that asserts any email.

### 2. On first sign-in, may a verified email in an allowed domain link an existing invited or active account without a prior local login?

**Recommendation.** Yes.

**Why.** That is how company SSO is used. The 0035 notes asked for invite proof or a local login first. Those notes assumed no domain list. With a required domain list and verified email, the extra step blocks the person the admin already added. Keep the notes' rule only if you reject allowed domains.

### 3. May one install have several providers at once?

**Recommendation.** Yes.

**Why.** Workspace plus a contractor IdP is a normal company. Mix-up is handled by binding the transaction to one provider and checking `iss` and `aud`.

### 4. Which library?

**Recommendation.** Add `openid-client`. Keep `jose` for Access. Do not hand-roll ID token checks. Do not use `jose` alone for this flow.

### 5. Require `email_verified`, or trust allowed domains?

**Recommendation.** Require `email_verified` by default. Per provider, an off-by-default flag trusts an email in the allowed domains when `email_verified` is missing. Never trust `email_verified: false`. Never trust an email outside the list. Document Entra's optional `email` claim.

### 6. Just-in-time account creation?

**Recommendation.** Optional, default off. Creates a person with no sites, no role, no operator flag. They see `/no-sites`.

**Why.** The 0035 notes left JIT as an open question and defaulted to no. Default off keeps invite as the way onto a site. On is useful when the company IdP is the staff directory and an operator will add people afterwards.

### 7. Skip Skewstone TOTP after SSO?

**Recommendation.** Yes. Password sign-in still uses TOTP when it is on.

**Why.** The IdP's MFA is the second factor. A second prompt after Google or Entra is noise, and SSO-only people may have no Skewstone TOTP.

### 8. Who keeps a password when a domain requires SSO?

**Recommendation.** Operators only. At least one operator must still have a password. Refuse a required-domain list that would leave no operator able to sign in with a password.

### 9. Back-channel or front-channel logout now?

**Recommendation.** Later. Local Sign out and deactivate stay the way a session ends.

### 10. Store provider access or refresh tokens?

**Recommendation.** No. Check the ID token, open a Skewstone session, discard the provider tokens.

### 11. Development switch for a private IdP?

**Recommendation.** Yes, `SITEBUILDER_OIDC_ALLOW_PRIVATE=1`, default off, refused in demo mode. Needed for the Docker Keycloak checklist. Not a GUI setting.

### 12. After the link exists, rewrite `identities.email` when the provider email changes?

**Recommendation.** No. The link wins. Email stays what Skewstone stored. Avoids unique-email collisions.

## Open questions for the maintainer

The twelve decisions above. None of them reopens connector OAuth, multisite, or "no approval step".

If you want the 0035 notes' stricter linking (invite proof, or a local login before linking an active account), say so. That is the one product choice that changes the sign-in path people will actually use.
