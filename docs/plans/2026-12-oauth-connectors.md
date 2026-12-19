# Plan: OAuth for MCP connectors

**Status:** approved 19 Dec 2026. The authorization server is this pull request. The builder screens are the next one. The connector guide waits for a manual pass.
**Date:** 19 Dec 2026.
**Repo:** GitHub `unkn0wn1/skewstone`. Read against `origin/main` at `defa69c7` when this plan was written. Commits `#421` to `#423` do not change the MCP door or `agent_tokens`. They finish the move of passwords, two-factor and sessions into `install.db`.
**Decisions already made (18 Dec, do not reopen):** Skewstone is the authorization server. Not Auth0. A connection is an ordinary token row (`kind: 'oauth'`, client name, redirect domain) owned by the person, so deny rules, budgets, pause and audit channel `oauth` apply. Consent shows the client name, the real redirect domain, the sites and the person's role. Access is Read only or Read and edit (`read` and `draft`). There is no publish switch. One admin on/off switch for app connections, on by default, no allow-list. Settings › Agents gets "Connect an AI app" and lists connected apps. Your account lists your own with Disconnect. `/agent/mcp` answers 401 with `WWW-Authenticate` pointing at protected-resource metadata. `rotate_token` refuses an OAuth connection. `get_site` says which app and access level. Bearer tokens stay. Company SSO is later and separate.

## Problem

ChatGPT, claude.ai and Grok connect to a remote MCP server by discovering an OAuth server and sending the person through a browser. They cannot be given an `sbt_` secret in a header. The gateway only accepts that secret.

Evidence in this repo:

- `server/utils/agent.ts` `signIn` reads `Authorization: Bearer` and, on 401, sets `WWW-Authenticate: Bearer realm="sitebuilder-agent"`. There is no `resource_metadata` parameter, so a connector cannot find a sign-in.
- `authenticateAgent` (`server/services/agent/tokens.ts`) rejects anything that does not start with `sbt_`. The hash is looked up in `install.db` `agent_tokens`.
- `docs/agent-gateway.md` still says OAuth (phase 4) is deferred, decided 20 Nov 2026. ADR 0018 says the same and that nothing blocks it later, because sign-in is one function that turns a credential into a token row.
- ADR 0035's companion notes describe a different design: an external provider is the authorization server, and Skewstone does not issue the tokens. That is company SSO. It is not this feature. ADR 0038 reserves audit channel `oauth` for "an external login used as an MCP credential" and says the token id is null, because that design has no local token row. This feature has a local row, so that sentence has to be amended (below).
- ADR 0016 (Sign in with xAI) is the assistant's own API credential. It is a device-code client of `auth.x.ai`. It is not an authorization server and not this feature.

What the three connectors actually require, checked 19 Dec 2026:

| Client | Source | What it requires |
| --- | --- | --- |
| ChatGPT | [OpenAI, Authentication](https://developers.openai.com/plugins/build/auth.md) and [Add a custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server) | Protected-resource metadata (RFC 9728), either at the well-known path or via `WWW-Authenticate`. Authorization-server metadata (RFC 8414). Authorization code plus PKCE S256. The `resource` parameter echoed on authorize and token (RFC 8707). CIMD preferred when `client_id_metadata_document_supported` is true (stable document `https://chatgpt.com/oauth/client.json` when the server returns `iss` on the redirect, otherwise a per-callback document). DCR still works and is registered once per connection. Public clients use `token_endpoint_auth_method` `none`. It also supports `private_key_jwt` if that method is advertised. It requests every OIDC scope we advertise (`openid`, `email`, `profile`) and will expect an ID token if we advertise them. |
| claude.ai (and Claude Desktop, mobile, Cowork) | [Claude, Authentication for connectors](https://claude.com/docs/connectors/building/authentication) | Same discovery. PKCE S256 on every authorize. CIMD when metadata advertises both `client_id_metadata_document_supported: true` and `none` in `token_endpoint_auth_methods_supported`. Otherwise DCR. Hosted apps redirect to `https://claude.ai/api/mcp/auth_callback`. Claude Code uses a Client ID Metadata Document and a loopback redirect on an ephemeral port (`http://localhost/callback` and `http://127.0.0.1/callback`, any port). It appends `offline_access` only if we list that scope, and it does that to obtain a refresh token. Refresh of a public client must rotate. A dead refresh token must be `invalid_grant`, not a custom code. Discovery, register and token must answer within 10 seconds. Refresh within 30. The token endpoint must accept `application/x-www-form-urlencoded`. Register accepts JSON. |
| Grok (grok.com) | [xAI, Connectors](https://docs.grok.com/grok/connectors), updated 10 Oct 2026 | The official page says: enter the MCP URL and complete whatever authentication it asks for. It does not name DCR, CIMD, PKCE or a redirect URI. Secondary write-ups describe the same discovery path as the other two and warn against hardcoding a callback. This plan treats Grok as that same path and does not hardcode a Grok redirect. The first real connection has to confirm the redirect host. |

The installed SDK is `@modelcontextprotocol/sdk` **1.32.2** (`package.json`, and `node_modules`). Its README says this line implements the MCP spec through **2025-11-25**, and that the 2026-07-28 spec is a later major. The authorization page for 2025-11-25 is [modelcontextprotocol.io/specification/2025-11-25/basic/authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization). In 2026-07-28, dynamic client registration is deprecated and stays for at least twelve months. The three connectors still use it. This plan targets 2025-11-25, which is what 1.32.2 implements, and keeps DCR.

The SDK ships Express handlers (`dist/esm/server/auth/router.js`, `handlers/authorize.js`, `token.js`, `register.js`, `revoke.js`, `metadata.js`) and the Zod schemas in `dist/esm/shared/auth.d.ts`. Those handlers import `express`, `cors` and `express-rate-limit`. Skewstone is Nitro and h3. Mounting the Express router would pull that stack into the server. The plan is thin h3 routes that import the SDK's **types and Zod schemas only**, and repeat the small pure checks (S256, redirect match, resource compare) beside a comment that names the SDK function they match.

## Scope

In:

- Skewstone as the OAuth 2.1 authorization server for the MCP resource, on the builder origin.
- Protected-resource metadata (RFC 9728) and authorization-server metadata (RFC 8414).
- Client ID Metadata Documents and dynamic client registration (RFC 7591) for public clients (`none`).
- Authorization code with PKCE S256, a consent page, the existing password login and two-factor, short-lived access tokens, rotating refresh tokens, reuse detection, and revocation (RFC 7009).
- Resource indicators (RFC 8707) so a token for one MCP address is refused at another.
- The connection stored as an `agent_tokens` row with `kind: 'oauth'`.
- The admin switch, the Settings › Agents panel, Your account Disconnect, the MCP and REST field changes, audit, docs.

Out:

- Auth0, or any hosted identity provider, as the authorization server.
- Company SSO. Generic OpenID Connect for how a person signs in to Skewstone stays the later P3 item. The 0035 notes stay notes.
- A client allow-list. A client can call itself anything.
- A publish scope or a publish switch. Publishing follows the person's role, as in the builder.
- `private_key_jwt`, client secrets, token introspection, and ID tokens. Advertising `openid`, `email` or `profile` would make ChatGPT request them and expect an ID token.
- Replacing bearer tokens. `sbt_` tokens, `create_token`, and clients that send a header stay as they are.
- The 2026-07-28 spec, and the SDK v2 line.
- An install-wide "global" screen. The switch lives on Settings › Agents until that screen exists.

## How it works today

People, identities, sessions and `agent_tokens` live in `install.db`. Each site has its own database. A site file keeps a token stub whose `secret_hash` is `install:<id>` so foreign keys hold. Nothing reads rights from the stub.

`agent_tokens` columns (`server/db/install-migrations.ts`, migration `0003`): id, identity, name, secret hash, prefix, access `read` or `draft`, rules, limits, IP list, `site_ids` (JSON or null), status `active` / `paused` / `revoked`, expiry, created by, created site, last used. There is no `kind`, no client name and no redirect domain.

Sign-in is `POST /api/v1/auth/login` then, when two-factor is on, `POST /api/v1/auth/login/totp`. The password check does not open a session. `twoFactorChallenge` returns a challenge and the session cookie is set only after the code (`openSession` in `server/services/sign-in.ts`). On current `origin/main`, two-factor reads `identities.totp` only. The session cookie is `httpOnly`, `SameSite=strict`, host-only. A cross-site navigation from claude.ai or chatgpt.com will not send it. That is what we want: the connector flow signs in on our origin.

After login, `app/pages/login.vue` follows `?next=` only through `safeNext` (`app/utils/safe-next.ts`): one leading slash, not `//` or `/\\`. The page uses the default layout, centred card, not the builder shell.

Cookie writes under `/api/v1` check `Origin` against `SITEBUILDER_ORIGIN`, or the forwarded origin when that env is unset (`server/middleware/api-auth.ts`). `/api/v1` refuses a bearer token. The agent door never reads the session cookie.

The MCP address for a named site is `/agent/s/<slug>/mcp`. `/agent/mcp` is a short address (`server/services/multisite/short-address.ts`):

- One active site: that site.
- A token whose `site_ids` lists exactly one site: that site.
- Several sites and no such token: **410**, body naming `/agent/s/<slug>/mcp`. An unauthenticated call takes this branch. It never reaches `signIn`, so it cannot send `WWW-Authenticate`.

The lookup that recognises a one-site token requires the `sbt_` prefix. An OAuth access token would fall through to the 410 on a multi-site install unless that lookup learns the new prefix.

Pause-all is `sites.settings.agent.paused`, default false (`shared/settings.ts`). `authenticateAgent` refuses with `agent_paused` when it is on, and when the token itself is paused. Rate limits are per token, counted in the site file. Failed bearer guesses are 20 per minute per IP (`hit` in `server/utils/rate-limit.ts`, in-memory, one process). Login is 10 per email per 15 minutes, twice that per IP.

`get_site` `you` (`server/services/agent/gateway.ts`) has `token_name`, `access`, the owner's role, `site_scope`, rules and limits. It does not say whether the caller is an app connection.

`rotate_token` is `regenerateAgentToken` (`server/services/agent/user-tokens.ts`). It replaces `secret_hash` and returns a new `sbt_` secret. Audit today writes `actor_type` `agent` and `details.agent.{tokenId,tokenName}` (`server/services/audit.ts`). The column enum is `user`, `ai`, `system`, `agent`. There is no `oauth` value.

Settings › Agents (`app/pages/settings/agents/index.vue`) has tabs Tokens, Changes, Activity, Alerts. Your account (`app/pages/account.vue`) lists the person's own tokens through `AiAccess`, with issue, regenerate and revoke.

`SITEBUILDER_ORIGIN` already exists. `builderOrigin()` in `server/services/gmail.ts` reads it and otherwise returns `http://localhost:3000`. The issuer must not silently become localhost on a public install.

Outbound fetches already have a guard (`server/services/net-guard.ts`): https, no credentials in the URL, no private, loopback or link-local addresses, checked again at connect time, redirects re-checked per hop. CIMD must use it.

The gateway is off unless `SITEBUILDER_AGENT_GATEWAY=1`. With `SITEBUILDER_AGENT_ACCESS=bypass`, `server/middleware/00.access.ts` skips the Access JWT only for `/agent` and `/agent/…`. `/.well-known/…` and `/oauth/…` are not skipped. An install that puts Access in front of the builder will block discovery and the browser sign-in until the bypass covers those paths too. The public demo already 404s the agent door on a public hostname. OAuth must do the same.

## Design

### Where authentication stops

OAuth is the gate that answers who the person is. It uses the builder's existing login (password, then two-factor, then the session cookie). It does not decide which sites they may open, and it does not replace that cookie on `/api/v1`.

There is one builder and one account. After the person is signed in, every site check is the one already used by a builder session and by an unscoped bearer token:

1. The URL picks the site. `/agent/s/<slug>/mcp` is that site. `/agent/mcp` is the only site, or else 410 when several sites are active and the credential is not limited to one of them.
2. `principalOnSite` loads the membership in `install.db`. The role is on that membership. An operator has no membership and can open every site, the same as in the builder.
3. `can()` allows or refuses the operation. The connection's `read` or `draft`, its deny rules, its rate limits, pause-all and the app-connections switch only narrow. They never grant a site or a role.

The site file's `users` row is a stub (id, email, name) so foreign keys hold. It is not the permission table. `users.role` is already gone. Do not read a role from it.

An OAuth access token is not a builder session. `/api/v1` keeps refusing bearers. The browser keeps the session cookie. Both doors resolve to the same identity, then the same membership check.

What OAuth itself stores about permission is only the narrowing the person picked: Read only or Read and edit. That level applies on every site they can open. The role on each site is still the ceiling. Read and edit on a site where they are a publisher publishes what a publisher can publish. On a site where they have no membership, the call is 403 even if the connection says draft.

Operators are not a second kind of connection. Same login. The operator flag is the permission that opens every site, including a site created after they connected the app. Consent says that in plain words.

The access token is still bound to one MCP URL (the `resource` it was issued for). That is a property of the credential, so a token stolen from one address cannot be replayed at another. It is not a limit on the person. The connection row has `site_ids` null, so it follows them the way their own bearer token does. A refresh may ask for a different site's URL. The server checks the membership and that site's app-connections switch before it issues the new access token.

### Issuer and resource

One authorization server per install. The issuer is `SITEBUILDER_ORIGIN` with no path, query or fragment. It must be `https`, except `http://localhost` and `http://127.0.0.1` for dev and tests. If `SITEBUILDER_ORIGIN` is unset, the OAuth routes answer 404 and the MCP 401 keeps today's `Bearer` challenge with no `resource_metadata`. Bearer tokens keep working. The GUI says to set the public builder address. Do not take the issuer from the `Host` header.

The resource is the MCP URL the client is calling, with no trailing slash and no fragment:

- `https://<origin>/agent/s/<slug>/mcp` for a site that exists.
- `https://<origin>/agent/mcp` only when that short address resolves to the only active site.

An access token issued for one of those is refused at the other. The connection underneath is not pinned to either. With several sites, the panel copies `/agent/s/<slug>/mcp`. An unscoped connection cannot use the short address (410), which is the rule an unscoped `sbt_` token already has. `tokenDecision` does not need a special OAuth case: `site_ids` is null, so the short address stays 410 until the caller uses a per-site URL.

The 410 does not carry `WWW-Authenticate`. The decided 401 applies once a site has been chosen and `signIn` refuses the caller.

### Metadata

Served only when the gateway is on and `SITEBUILDER_ORIGIN` is usable. `Cache-Control: no-store` is wrong for metadata. A short `max-age` (60 seconds) is enough. CORS `*` on these reads. No cookies.

Protected resource, one document per MCP address, path-inserted as RFC 9728 and the SDK's `getOAuthProtectedResourceMetadataUrl` do it:

- `GET /.well-known/oauth-protected-resource/agent/s/<slug>/mcp`
- `GET /.well-known/oauth-protected-resource/agent/mcp` (only while the short address resolves to one site; otherwise 404)

```json
{
  "resource": "https://builder.example.org/agent/s/harbour/mcp",
  "authorization_servers": ["https://builder.example.org"],
  "scopes_supported": ["read", "draft"],
  "bearer_methods_supported": ["header"],
  "resource_name": "Harbour"
}
```

`resource` is that exact string. Clients send it back as the `resource` parameter. Validate the document with `OAuthProtectedResourceMetadataSchema`.

Authorization server, once:

`GET /.well-known/oauth-authorization-server`

```json
{
  "issuer": "https://builder.example.org",
  "authorization_endpoint": "https://builder.example.org/oauth/authorize",
  "token_endpoint": "https://builder.example.org/oauth/token",
  "registration_endpoint": "https://builder.example.org/oauth/register",
  "revocation_endpoint": "https://builder.example.org/oauth/revoke",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["none"],
  "client_id_metadata_document_supported": true,
  "authorization_response_iss_parameter_supported": true,
  "scopes_supported": ["read", "draft"]
}
```

Do not publish `/.well-known/openid-configuration`. Do not list `offline_access`, `openid`, `email` or `profile`. Always return a refresh token on the code grant, so Claude does not need `offline_access` to get one. PR 3 confirms that against a real Claude connection. If Claude ignores a refresh token it did not ask for, add `offline_access` and nothing else.

`authorization_response_iss_parameter_supported` is set because every redirect back to the client, including errors, adds `iss` equal to the issuer (RFC 9207). ChatGPT then uses its stable CIMD document instead of a per-callback one. The field is not on the SDK's `OAuthMetadataSchema`. That schema is loose, so the extra field survives a parse. `client_id_metadata_document_supported` is on the schema.

Nitro may ignore a `server/routes/.well-known/` folder because of the leading dot. If it does, register the two well-known paths from a plugin. The paths above are the ones clients fetch. Do not invent a prettier alias and hope.

### The 401

When the MCP handler's `signIn` returns 401 and OAuth is advertised for this resource:

```http
WWW-Authenticate: Bearer error="invalid_token", error_description="Sign in to connect this app.", resource_metadata="https://builder.example.org/.well-known/oauth-protected-resource/agent/s/harbour/mcp", scope="read draft"
```

`scope` lists both levels so the connector requests both and the person can still pick one on the consent page. A challenge of only `read` would stop Claude from offering edit. The SDK client parses `resource_metadata` with `extractWWWAuthenticateParams`. A test should use that function, not a hand-rolled split.

A 410 is unchanged and has no challenge. A 403 (wrong site, IP list, no membership) is not a 401 and does not start a new OAuth dance.

### Clients

Two ways in. No allow-list. The consent page is the control.

**Client ID Metadata Documents.** When `client_id` is an `https` URL with a non-root path, fetch that URL server-side through `net-guard` (`assertPublicDestination`, size cap 64 KiB, timeout 5 seconds, redirects re-checked). Parse with `OAuthClientMetadataSchema`. Require the document's `client_id` to equal the URL exactly. Cache with the response `Cache-Control`, and never longer than one hour. Re-fetch when the cache is stale, before trusting redirect URIs. Do not follow a document that points at a private address. Do not store a secret. Refuse `private_key_jwt` and any method other than `none` or omitted: we do not advertise the other methods, and accepting them without checking a signature would let anyone claim a confidential client.

**Dynamic registration.** `POST /oauth/register`, JSON, CORS `*`, 201 with the SDK's full client schema. `client_id` is a UUID. No `client_secret`. `token_endpoint_auth_method` must be `none` or omitted. Anything else is `invalid_client_metadata`. Redirect URIs are stored exactly as sent, after the checks below. The row lives in `install.db`, not in a site file.

Redirect URI rules, for both kinds:

- Exact string match at authorize time. No wildcards.
- `https` only, no userinfo, no fragment.
- Loopback exception, matching the SDK's `redirectUriMatches`: `http://localhost`, `http://127.0.0.1` and `http://[::1]`, any port, and the scheme, host, path and query still match. `localhost` does not match `127.0.0.1`. This is what Claude Code needs. Consent shows "this computer (localhost)" and the spec's warning that any local process can take the port.
- Refuse custom schemes (`cursor://` and similar) until a connector we support needs one.

Abuse limits, using the existing in-memory `hit`. The SDK's Express defaults are the starting point:

| Route | Limit |
| --- | --- |
| `POST /oauth/register` | 20 per hour per IP, and 100 per hour for the whole process |
| `GET` or `POST /oauth/authorize` | 100 per 15 minutes per IP |
| `POST /oauth/token` and `POST /oauth/revoke` | 50 per 15 minutes per IP |
| CIMD fetches | 30 per hour per IP, counted before the outbound call |

A registration that never reaches consent is deleted after 24 hours. Cap stored registrations at 500. Past that, the oldest registration that has no connection is deleted. CIMD clients are not rows, so they do not fill the table. Failed register attempts are the same limit. Do not log the body of a register call beyond the redirect host and the client name.

### Authorize, login, two-factor, consent

`GET` or `POST /oauth/authorize`. Parameters from the query or a form body. Validate in the SDK's order:

1. `client_id` and `redirect_uri` before any redirect. An unknown client, a CIMD fetch failure, or a redirect that does not match is a 400 JSON body. Never redirect to an unregistered URI.
2. Then `response_type=code`, `code_challenge`, `code_challenge_method=S256`, optional `scope`, optional `state`, and `resource`. A failure here redirects to the registered URI with `error`, `error_description`, `state` (if we have it) and `iss`.
3. `resource` must be present and must be one of this install's MCP addresses, as above. Anything else is `invalid_target` (the SDK's name for a bad RFC 8707 resource).
4. The app-connections switch for that site must be on. If it is off, redirect `access_denied` with a plain description. Do this before showing consent.
5. Store the request in `install.db` (`oauth_transactions`): client, redirect URI, challenge, state, resource, requested scopes, site id, created at. It expires in 10 minutes. The id is unguessable. The redirect URI is not put in the query string.

Then:

- No session cookie: redirect to `/login?next=/oauth/consent/<id>`. `safeNext` already allows that path. The transaction id is not a URL.
- Session present, two-factor not finished: this does not happen. Login does not set the cookie until the code is accepted. Consent is never shown on a challenge.
- Session present: show the consent page.

The consent page is a builder page on the default layout, the same card language as `app/pages/login.vue` (not the builder shell). It can be wider than the login card when the person has several sites. It shows:

- "This app calls itself {client_name}." The name is not a heading and not a logo. Do not fetch `logo_uri`.
- The redirect host, large. For loopback, "this computer (localhost)" plus the warning.
- The person's name.
- Every site they can open, and their role on each. The site in this address is marked. An operator is told they are an operator and the app can act as them on every site, including sites added later.
- One sentence: the app acts as them on those sites, and a site they later lose access to stops working on its own.
- Read only, or Read and edit. Edit is missing when the client did not ask for `draft`. The page says that Read and edit can publish whatever their role on that site can publish. There is no separate publish control.
- Allow and Cancel.

Cancel redirects `access_denied`. Allow creates the connection and the code, then redirects with `code`, `state` and `iss`.

The consent POST checks `Origin` against `SITEBUILDER_ORIGIN`, the same way `/api/v1` does. `SameSite=strict` already drops the cookie on a cross-site POST. The check stays so a later cookie change does not open the gap. The transaction is bound to the session's identity at POST time, not at GET time, so a transaction started by one person cannot be finished by another.

A person who cannot open the site in the resource URL, and who is not an operator, sees a plain refusal and we do not redirect a code. Being signed in is not enough for that address. A deactivated identity cannot sign in, so they cannot consent. Someone who can open other sites is told to use one of those addresses. The list is `sitesFor`, the same list as the builder switcher. It does not include sites they cannot open.

Every Allow creates a new connection. A second visit from the same app does not silently reuse the old row. The person can disconnect the old one.

### Token row, access token, refresh token

`agent_tokens` gains:

| Column | Bearer row | OAuth row |
| --- | --- | --- |
| `kind` | `bearer` (default, so existing rows stay valid) | `oauth` |
| `client_id` | null | the UUID or the CIMD URL |
| `client_name` | null | the name at consent time, untrusted, max 120 characters |
| `redirect_host` | null | the hostname only |
| `secret_hash` | SHA-256 of the `sbt_` secret | `oauth:<id>`, which never matches a SHA-256, same idea as the site stub |
| `prefix` | `sbt_` plus four characters | `oauth` |
| `site_ids` | as today | null. The connection follows the person. Memberships gate each site |
| `access` | `read` or `draft` | the level the person picked. It narrows every site. It does not grant one |
| `expires_at` | as today, 90 days unless "never" was chosen | 30 days from consent. Nothing on this path may set it further out |
| `name` | the person's label | the client name, so current lists show something |

Rules, limits, IP list, pause, revoke and the owner stay on this row. A new connection starts with no deny rules, default rate limits, and no IP list. An admin can add those afterwards with `update_token`. The owner is the person who consented. `created_by` is that same person, so the operator-promotion pause (ADR 0036) does not freeze a connection the person made themselves.

Access tokens and refresh tokens are not the row's secret. They live in `install.db` `oauth_credentials`:

| Column | Use |
| --- | --- |
| `token_id` | the connection |
| `kind` | `code`, `access` or `refresh` |
| `secret_hash` | SHA-256, unique |
| `family_id` | refresh family. A code and the tokens issued from it share one |
| `replaced_by` | set when a refresh token is rotated |
| `expires_at` | below |
| `resource` | the exact resource string |
| `code_challenge` | codes only |
| `redirect_uri` | codes only |

Prefixes, so a log line and the audit denylist can see the kind: authorization code `sbc_`, access token `sbo_`, refresh token `sbr_`. 32 random bytes, base64url. Not a JWT. No JWKS. The audit denylist that rejects `sbt_` also rejects these three prefixes.

Lifetimes:

| Credential | Lifetime | Notes |
| --- | --- | --- |
| Authorization code | 60 seconds, single use | PKCE S256 checked with `node:crypto` (`SHA-256`, base64url, no padding), the same check as the SDK's `verifyChallenge`. A second use of a code that already issued a connection revokes that connection. |
| Access token | 1 hour | `expires_in: 3600`. The SDK's bearer check rejects a token with no expiry. |
| Refresh token | until the connection's `expires_at` | Rotated on every use. The old row stays, with `replaced_by` set, so reuse can be seen. |
| Connection | 30 days | Hard cap. After that, refresh returns `invalid_grant`. The person connects again. `update_token` may shorten the expiry. It may not push it past 30 days from consent. There is no "never". |

`POST /oauth/token` accepts only `application/x-www-form-urlencoded`. Grants: `authorization_code` and `refresh_token`. `client_credentials` is `unsupported_grant_type`. The body must include `resource`. On the code grant it must equal the resource stored on the code. On the refresh grant it must be one of this install's MCP addresses, the person must be able to open that site, and that site's app-connections switch must be on. The issued access token is bound to the resource just requested, not to every site the person can open. Public clients send `client_id` and no secret. A secret, if sent, is ignored only when the client has none. A wrong `client_id` is `invalid_client`.

Refresh rotation: the response carries a new access token and a new refresh token. The presented refresh token is marked replaced in the same transaction as the insert. Presenting a refresh token that already has `replaced_by` revokes the whole connection (status `revoked`, reason `refresh_reuse`), deletes nothing (the hashes stay so a third replay is still recognised), writes the audit row, and returns `invalid_grant`. Presenting a revoked, expired, or paused-by-reuse token returns `invalid_grant` and does not issue anything.

`authenticateAgent` gains a branch. `sbt_` is unchanged. `sbo_` hashes to an access credential, loads the connection, checks the credential's expiry and the resource against the URL that was authorised for this request, then runs the existing checks: connection not revoked or expired, IP list, `site_ids`, pause-all, token pause, the new app-connections switch, identity active, `principalOnSite`. The actor is the same shape as a bearer sign-in, with `agent.tokenId` set to the connection id. An `sbr_` or `sbc_` presented as a bearer is the ordinary 401. It is not looked up as a refresh.

Pause-all and the app-connections switch refuse the access token at MCP with the existing `agent_paused` shape, or a sibling message for the switch ("App connections are switched off for this site."). Refresh during either of those does not rotate and does not revoke. It returns `temporarily_unavailable`, so a client that follows the OAuth error list retries later and still holds a valid refresh token. `invalid_grant` would make Claude throw the grant away. That is the wrong result for a switch an admin will turn back on.

A demoted person is not revoked. The next call uses their new role, and `can()` is the ceiling, same as a bearer token (ADR 0036). Losing a membership fails `principalOnSite` with 403 on that site only. Refresh for that site's resource returns `invalid_grant`. Their other sites keep working, because the connection was never the thing that granted the site. A deactivated identity fails with 401 on every site, and refresh returns `invalid_grant`. A deleted site makes `/agent/s/<slug>/mcp` a 404 before sign-in. Refresh for that resource returns `invalid_grant`. The connection stays until someone disconnects it. `delete_site` is not a built operation. Do not add a special hook onto `discardSite`.

### Revoke

`POST /oauth/revoke`, form body, `token` and optional `token_type_hint`. RFC 7009: an unknown token is still 200. Revoking either the access token or the refresh token revokes the connection, which stops every credential on it. The person's Disconnect and an admin's Revoke do the same thing through `revoke_token`.

### Admin switch

One boolean per site, `sites.settings.agent.appConnections`, default **true**. The object is `.strict()`, so the field has to be added to `shared/settings.ts` with a default. Missing on old rows means on.

This is a permission, not part of the login. The login is once for the install. Whether an app may act on a site is decided per site, next to pause-all, because a site admin already manages that site from Settings › Agents. There is no install-wide switch until the global screen exists. Turning it off on Harbour does not sign the person out, and it does not stop the same connection on Canal.

An admin (the existing `settings.manage` right) turns it off from Settings › Agents, and over MCP with a new operation next to `set_agents_paused`. Off means: authorize for that site's resource returns `access_denied`, and existing access tokens for that resource fail. The connection row is not deleted. Turning it back on makes refresh for that resource work again. Bearer tokens are not affected. Pause-all still stops both kinds on that site.

### Audit

Keep `actor_type` as it is. Adding `oauth` to the enum is a bigger change than this feature needs, and the actor is still the person. For a call made with an OAuth connection:

- `actor_type` stays `agent`.
- `details.agent` is `{ tokenId, tokenName }`, the connection, never the access token or the refresh token.
- `details.via` is `oauth`. Bearer calls stay without that value (they are the `token` channel in ADR 0038's words).

Amend ADR 0038: the sentence that says an `oauth` credential has a null token id assumed there was no local row. A connector connection is a token row, so the id and the name are recorded. The 0035 notes are unchanged and are not this design.

Also record, on the site in the address they connected (the call still has a site, even though the connection is not limited to it):

| Action | When |
| --- | --- |
| `agent.oauth.consented` | Allow. Fields: client host, access, site id. Not the code. |
| `agent.oauth.denied` | Cancel. |
| `agent.oauth.refresh_reused` | Reuse detection revoked the connection. |
| `agent.token.revoked` | Disconnect, admin revoke, or RFC 7009. Already exists. |
| `agent.app_connections_off` / `agent.app_connections_on` | The switch. |

Do not audit every refresh or every MCP call beyond the audit the call already writes. Do not write the client secret (there is none), the code, the verifier, or any `sbo_` / `sbr_` / `sbc_` value.

Registration is not a person's action. A counter and the rate limit are enough. Do not write a row per register.

### GUI

Settings › Agents, Tokens tab, above the bearer list:

- "Connect an AI app." The per-site MCP address and a copy button. One line each for ChatGPT, Claude and Grok, pointing at the guide. With one site, a note that `/agent/mcp` is the same site. With several, no suggestion to use the short address.
- The switch, visible when the person has `settings.manage`. Copy: "Allow AI apps to connect to this site." On by default.
- "Connected apps": name, redirect host, access, last used, status. The reach column says "Every site you can open", not a single site. Pause and revoke, the same rights as a bearer token. No regenerate button.

Your account, under AI access: the person's own connections, with Disconnect. The owner may always revoke, which `revokeAgentToken` already allows. No pause control there.

The consent page is described above. Pages and components do not call `api()`, `$fetch` or `can()`. A composable does.

### MCP and REST

`list_tokens` adds `kind`, `client_name`, `redirect_host`. Null on a bearer token.

`update_token` may change access, rules, limits, pause and expiry on an OAuth connection. Expiry cannot be set more than 30 days after consent. It may not set `site_ids`. A plain error says the connection follows the person's site access.

`revoke_token` works unchanged.

`rotate_token` throws before it mints a secret: "This is an app connection. Disconnect it and connect the app again."

`get_site` `you` adds `connection` (`oauth` or `bearer`), `app_name` and `app_redirect_host`. `access` is already there. The access meaning for `draft` stays the sentence that publish follows the owner.

`create_token` stays bearer-only. It does not grow an OAuth mode.

REST is the same operations. No new REST shape.

### Cloudflare Access and the demo

When `SITEBUILDER_AGENT_ACCESS=bypass`, `00.access.ts` also skips:

- `/.well-known/oauth-protected-resource` and everything under it
- `/.well-known/oauth-authorization-server`
- `/oauth/`

`docs/agent-gateway.md` gains the matching Bypass paths. The bypass is still only for operators who use Access. The app's own sign-in is the boundary (ADR 0042, 16 Dec).

Demo mode: OAuth answers 404 on a public hostname, the same rule as `agentGatewayEnabled`. The public demo must not be an open authorization server.

## Threat model

| Threat | What we do |
| --- | --- |
| Open redirect | Redirect only after `redirect_uri` matches a registered URI. Errors before that are a 400, not a redirect. Login `next` is `safeNext` only. The transaction stores the redirect. The query string does not. |
| Client impersonation | CIMD is fetched by us and the document's `client_id` must equal the URL. DCR clients are public and untrusted. PKCE binds the code to the client that started the request. We do not accept a client secret we did not issue, and we do not issue one. |
| Phishing via a look-alike name | The name is shown as "this app calls itself". The redirect host is the prominent line. No logo fetch. No brand allow-list, so we do not special-case the string "ChatGPT". |
| CSRF on consent | Session cookie is `SameSite=strict` and `httpOnly`. The POST also checks `Origin` against `SITEBUILDER_ORIGIN`. The transaction is bound to the identity at POST time. Authorize itself is a cross-site navigation and must not require the builder origin. |
| Authorization-code theft | PKCE S256 required. Code lives 60 seconds and works once. A replay revokes the connection that was issued. `iss` on the redirect stops a mix-up with another authorization server. |
| Token theft | Access tokens last one hour, are stored as hashes, and are bound to one resource. Refresh tokens rotate. Reuse revokes the family. Nothing secret is logged. The audit denylist rejects the new prefixes. |
| Refresh replay | The replaced row is kept. A second presentation revokes the connection and returns `invalid_grant`. A third presentation still finds the revoked row. |
| A demoted person | The connection stays. The next call uses the new role. `draft` does not outrank `can()`. |
| A removed or deactivated person | Losing one membership is 403 on that site and `invalid_grant` on refresh for that site's URL. Other sites keep working. Deactivation is 401 everywhere and `invalid_grant` on refresh. Same checks as a bearer token, because both end in `authenticateAgent`. |
| A deleted site | The MCP path is 404. Refresh returns `invalid_grant`. The row remains so it can be disconnected. |
| The pause switch | Pause-all already runs inside `authenticateAgent`, so OAuth access tokens stop. The app-connections switch is checked in the same place. Refresh returns `temporarily_unavailable` and is not rotated, so the grant survives until the admin turns the switch back on. |
| Registration flooding | The per-IP and process caps, the 24-hour sweep, and the 500-row cap. CIMD does not insert a row. |
| SSRF through a CIMD URL | `net-guard`, size cap, timeout, redirect hops re-checked. A private address is a failed client, not a fetched document. |
| Host-header issuer | The issuer is `SITEBUILDER_ORIGIN` only. Unset means OAuth is off. |
| A connector used as a confused deputy | The access token's resource must match the URL it is sent to. A refresh token may ask for another site, and that ask is refused unless the person can open it and the switch there is on. The connection never grants the site. |
| Login CSRF / session fixation | We use the existing login. The connector flow does not mint a session of its own. Two-factor still stands between the password and the cookie. |

## Files by layer

Protocol routes are transport, like `server/api/v1/auth/**`. They are not operations. They decode, call the OAuth service, and encode. They do not call `can()`, read a role, or touch the database themselves.

| Layer | Files |
| --- | --- |
| Routes (h3) | `server/routes/oauth/authorize.ts`, `token.post.ts`, `register.post.ts`, `revoke.post.ts`. Well-known GET handlers, or a plugin if the dot folder is ignored. `server/routes/agent/mcp.ts` and `server/utils/agent.ts` for the 401 header. `server/middleware/00.access.ts` for the extra bypass. |
| Service | `server/services/oauth/` (clients, transactions, codes, tokens, refresh, revoke, metadata documents). No HTTP. Uses `net-guard` and the token store. Does not call `can()`. |
| Repo | `server/repos/` queries for the new install tables, if that is where new SQL is landing. Otherwise the install SQL lives next to `server/services/agent/token-store.ts` and moves when that file moves. Do not import drizzle outside `server/repos/` and `server/db/`. |
| Schema | `server/db/install-migrations.ts` (next install migration). `shared/settings.ts` for `agent.appConnections`. |
| Existing token path | `authenticateAgent`, `tokenDecision` in `short-address.ts`, `regenerateAgentToken`, `tokenSummary`, `getSite`. |
| Operation | `set_app_connections` beside `set_agents_paused` (`defineOperation`, `settings.manage`). `list_tokens`, `update_token`, `rotate_token`, `get_site` gain fields or the refusal. No new permission check inside the operation. |
| Policy | No new role. The switch and the token narrowing are inputs `authorise` already understands once the row is a normal token. Do not teach the OAuth service to compare roles. |
| Composable | Extend `app/composables/useAgentTokens.ts`, or add `useConnectedApps.ts` and `useOAuthConsent.ts`. These call `api()` or the OAuth route. |
| Page | `app/pages/oauth/consent/[id].vue` (default layout, login card). `app/pages/settings/agents/index.vue` and `app/components/settings/agents/`. `app/pages/account.vue` and `app/components/users/AiAccess.vue`. |
| Audit | `server/services/audit.ts` denylist prefixes, and the new action names. |

`server/api/v1/ALLOWLIST.md` does not grow. These routes are outside `/api/v1`.

## Acceptance criteria

- With the gateway on and `SITEBUILDER_ORIGIN` set, a 401 from a resolved MCP address carries `resource_metadata`, and the SDK's `extractWWWAuthenticateParams` reads it.
- The protected-resource document and the authorization-server document parse with the SDK schemas. `code_challenge_methods_supported` is `["S256"]`. `token_endpoint_auth_methods_supported` includes `none`. CIMD is advertised. OIDC scopes are not.
- An unauthenticated `/agent/mcp` on a two-site install is still 410 and has no `WWW-Authenticate`.
- A public client can register, or can present a CIMD URL, then finish login (including two-factor when it is on), consent, and call `tools/list` with the access token.
- Consent shows the self-claimed name, the redirect host, every site the person can open, and their role on each. The person can pick Read only or Read and edit. Edit is absent when the client did not ask for `draft`. There is no publish control. An operator is told the app can act on every site.
- An access token for site A's URL is rejected on site B's URL. A refresh that asks for site B succeeds when the person can open B and B's switch is on, and the new access token works only at B.
- A connection expires 30 days after consent. `update_token` cannot extend it past that.
- `/api/v1` still rejects the access token. The builder session is the cookie.
- Refresh returns a new refresh token. The old one then fails, and the connection is revoked. A further replay still fails.
- `rotate_token` on an OAuth connection returns the plain refusal and does not change the hash.
- `get_site` names the app, the redirect host and the access level.
- Pause-all and the app-connections switch stop access tokens. Bearer tokens ignore the app-connections switch. Turning the switch off does not delete the row.
- A deactivated owner is 401 on every site. Losing one membership is 403 on that site and the other sites keep working. A demoted owner keeps the connection and loses the rights the role lost.
- The public demo does not serve OAuth on a public hostname.
- With Access bypass on, the well-known and `/oauth/` paths skip the in-app Access check.

## Tests

Unit and HTTP tests in vitest, the same server harness as `tests/api/server.ts`.

- Metadata documents against `OAuthProtectedResourceMetadataSchema` and `OAuthMetadataSchema`.
- 401 header through `extractWWWAuthenticateParams` from `@modelcontextprotocol/sdk/client/auth.js`.
- Redirect matching: exact https, fragment rejected, loopback port ignored, `localhost` not equal to `127.0.0.1`, unregistered host is a 400 and not a redirect.
- PKCE: a wrong verifier is `invalid_grant` and the code cannot be tried again.
- CIMD: document `client_id` must equal the URL. A private address is refused without a connection. Use the net-guard resolver hook so the test does not dial the network.
- DCR: method other than `none` is rejected. The 21st register from one IP in an hour is rate limited.
- Consent CSRF: a POST with a foreign `Origin` is 403 and issues no code. A password-only session is not enough when two-factor is on.
- Resource: omit it and it fails. An access token for site A presented at site B fails. A refresh that names site B succeeds when the membership and the switch allow it, and fails when they do not.
- Refresh rotation and reuse, including a third replay after revocation. A connection older than 30 days fails refresh.
- Short address: one site resolves. Two sites and no token is 410. An OAuth connection (`site_ids` null) on two sites is also 410, same as an unscoped `sbt_` token. The per-site URL is the one that works.
- `rotate_token` refusal. `get_site` fields. Switch off. Pause-all. Deactivated, removed, demoted.
- Audit rows contain no `sbo_`, `sbr_` or `sbc_` string.

End to end, in the same harness: build an `OAuthClientProvider`, call the SDK's `auth()` against the test server, answer the authorize redirect by posting login and consent over HTTP, then open a `StreamableHTTPClientTransport` with the resulting access token and call `tools/list`. Refresh once through the SDK and show the old refresh token failing. This is the test that the schemas and the routes agree with the client the connectors are built from. It does not replace a manual pass against ChatGPT, claude.ai and Grok (see docs).

## Docs and changelog

In the PR that turns the flow on for a person:

- `docs/agent-gateway.md`: OAuth is the way to connect ChatGPT, claude.ai and Grok. Bearer tokens stay for clients that can send a header. The 401, the addresses, and the Access bypass paths.
- `docs-site/guide/connect-ai.md`: the steps each app shows (paste the per-site address, sign in, read the redirect host, pick access). Say that the name on the consent page is chosen by the app.
- ADR 0018: replace the "OAuth deferred" update with a short amendment that this is built, and point at this plan.
- ADR 0038: the `oauth` channel records the connection's token id and name. `details.via` is `oauth`.
- Do not rewrite the 0035 notes into this design. Add one line that connector OAuth is not that note.
- Changelog fragment `changes/unreleased/oauth-connectors.md`: one bullet, what changed for the person connecting an app.
- `npm run agent-docs` if `get_site`, `list_tokens`, `update_token` or `rotate_token` descriptions change, then the docs-site generator.

No container ids, hostnames or this install's origin in the committed docs. The guide uses `https://<builder>/agent/s/<slug>/mcp`.

## Size

**M.** The protocol is the bulk. The GUI is a panel, a list and a page that copies the login card. Three pull requests, below. The gateway flag stays the outer switch, so the first PR can merge while `SITEBUILDER_AGENT_GATEWAY` is unset and nothing is exposed.

## PR split

**PR 1, the authorization server.** Install migration. Metadata. 401. Clients, CIMD, DCR. Authorize, consent page, token, refresh, revoke. `authenticateAgent` and the short-address lookup. Audit events and the denylist. The app-connections flag stored and enforced, with the operation but not the screen. Tests, including the SDK client flow. ADR 0018 and ADR 0038 amendments, and the agent-gateway auth section. The changelog fragment and the generated tool docs are in this PR, because the operation ships here and the guide PR waits.

**PR 2, the builder screens.** Settings › Agents panel, the switch, the connected-apps list. Your account Disconnect. `list_tokens`, `update_token`, `rotate_token` and `get_site` fields, if any of that text was left out of PR 1. Generated tool docs.

**PR 3, the guide.** `docs-site/guide/connect-ai.md` and a manual note of the three connector passes. This PR is docs only. It waits until someone has clicked through ChatGPT, claude.ai and Grok against a real origin, because the Grok callback host is not in xAI's docs. It is not part of this work.

PR 1 is the one to review slowly. It is the security boundary.

## Settled in review

19 Dec, from the maintainer:

1. **One login.** The connection does not pick sites. After sign-in, each call is allowed or refused from the membership (or the operator flag) on the site in the URL. `site_ids` on an OAuth row is null.
2. **Operators use that same rule.** The operator flag is the permission. There is no pinned operator connection and no second kind of grant.
3. **The connection lasts 30 days at most.** No "never", and `update_token` cannot extend it past 30 days from consent. Bearer tokens keep their own 90-day default.
4. **The app-connections switch stays per site.** The login is install-wide. The switch is a permission on that site, beside pause-all. Off on one site does not affect the person's other sites or their builder session.
5. **Loopback redirects are allowed**, any port, for `localhost`, `127.0.0.1` and `[::1]`. Custom schemes are not.
6. **Pause and the switch do not kill the grant.** Refresh returns `temporarily_unavailable`, does not rotate, and does not revoke. Access tokens fail at MCP until the site is opened again.
7. **Do not advertise `offline_access`.** Always return a refresh token on the code grant. Confirm against a real Claude connection in PR 3. If Claude ignores a refresh token it did not ask for, add `offline_access` and nothing else.

## Open questions for the maintainer

None from this review. The switch in item 4 is the conclusion drawn from "one login, then permissions". Say if you want that one boolean for the whole install instead.
