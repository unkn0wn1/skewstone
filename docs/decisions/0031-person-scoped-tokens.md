# 0031: An agent token belongs to a person, and each call is for one site

- **Status:** Accepted (Spencer, 13 Dec 2026: "a token is the person")
- **Date:** 2026-12-13
- **Supersedes in part:** [0021](0021-multisite.md) (a site holds its own agent tokens; "token looked up in that site's file; a token for A never matches B"), [0018](0018-agent-gateway.md) (a token row lives in the site it was made on)
- **Touches:** [0005](0005-rollback-and-approval.md) (a token is its owner), [0025](0025-multisite-delivery-plan.md) (gate 7), [0029](0029-every-write-undoable.md) (undo of token writes)

## Context

ADR 0005 says a token is the person: whatever they can do in the builder, their token can do, checked only by `can()` / `canOnSite()`. Since multisite (ADR 0021, 0025) a person is one identity in `install.db` with a membership (role, status) per site. Agent tokens did not follow. `agent_tokens` is a table in each site file, `authenticateAgent` looks the secret up in that file only, and a publisher on two sites needs two tokens. The token is a per-site credential, not the person.

## Decision

### 1. The token lives with the identity

`install.db` gets `agent_tokens`. It is the only place a secret is checked.

```ts
interface InstallToken {
  id: string                 // agt_…, unchanged for migrated tokens
  ownerUserId: string        // the person it acts as (identities.id, column identity_id)
  name: string; prefix: string; secretHash: string   // sha-256, unique
  access: 'read' | 'draft'
  rules: AgentRule[]         // deny rules, as today
  limits: Partial<RateLimits> | null
  ipAllow: string[] | null
  siteIds: string[] | null   // null: every site the person can open, now and later
  status: 'active' | 'paused' | 'revoked'; pausedReason: string | null
  expiresAt: string | null; createdAt: string; createdBy: string; createdSiteId: string
  lastUsedAt: string | null; lastUsedIp: string | null; revokedAt: string | null
}
```

The site file keeps a stub row in its own `agent_tokens` for each token used there. It has the same id, owner and name. Its `secret_hash` is `install:<id>`, which never matches a sha-256. The stub exists only so the site's foreign keys hold (`changes.token_id`, soul and plugin proposals). It works like the `users` stub that keeps people's foreign keys working (ADR 0021, "people"). Nothing reads rights from it.

### 2. The site is chosen by the URL, as in the builder

| Door | Site |
| --- | --- |
| `/agent/mcp`, `/agent/v1/…` | the only site. With several sites: a token whose `site_ids` lists exactly one site uses that site. A token for several sites, or no token, is a 410 naming `/agent/s/<slug>/mcp`. A browser session uses the last site it opened. |
| `/agent/s/<slug>/mcp`, `/agent/s/<slug>/v1/…` | that site. This is the address to give a connector. |

This is the same rule the builder uses (`/api/v1/s/<slug>/…`), and the same router already does it (`server/services/multisite/route.ts`). An unknown slug is a 404 before sign-in. A request with no token or a wrong one gets 401 on a site that exists, so the 403s below tell a signed-in person nothing a stranger could not already learn.

**Why not a `site` parameter:** it would be a new input on every one of the 120+ tools and every OpenAPI path, and each handler would have to honour it. With the URL, the site context exists before sign-in, so pause-all, rate limits, deny rules, audit and `can()` all bind to `ctx.siteId` with no new code path to forget. MCP clients configure one URL per server. One token is pasted into one connection per site.

### 3. Sign-in and authorization per call

```
Bearer sbt_… on /agent/s/harbour/mcp
  ctx = site from the URL
  token = install.agent_tokens by sha-256           missing, revoked, expired → 401
  ip not on token.ipAllow                           → 403
  token.siteIds set and ctx.siteId not in it        → 403 "limited to other sites"
  agents paused on this site / token paused         → agent_paused
  identity not active                               → 401
  actor = principalOnSite(install, identity, site)  null (no or inactive membership, not an operator) → 403
  stub row and person row in the site file (foreign keys)
  invoke(ctx, principal) → can(actor, action), the token's deny rules, limits counted in this site
```

There is no token-only rule anywhere: the role comes from the membership on this site, as in the builder. A platform operator acts on every site with no membership, as in the builder.

### 4. Narrowing to sites

`site_ids` (MCP and REST) / `siteIds` (builder) narrows a token to some of the person's sites. It never widens: authorization still needs a membership. A site the person cannot open is refused when the list is saved.

- **Your own token:** default `null` (all your sites). You may name any of your sites.
- **A token made for someone else** (an admin issuing one, or `owner_user_id`): the maker sees the secret, so the token is pinned to sites where the maker may act as that person. The default is the current site. A `null` reach for anyone who is not an operator would hand the maker every site that person joins later. **An operator's token follows that person** when no list is named (Spencer, 17 Dec 2026). The builder has no install-wide screen, so the site you are standing on is not a choice, and only an operator can mint for an operator. A named list still narrows.
- **A token minting a token:** the child's reach is inside the parent's (the existing rule, never wider than its maker).
- **Changing someone else's token** (update, pause, resume, revoke, rotate): the caller needs that right, `settings.manage`, on every site the token can reach, old and new. If the caller is a token, that token must also reach those sites. This is today's one-site rule applied per site. On a single-site install it is exactly today's rule. The owner may always revoke their own token. A caller who rotates someone else's unrestricted token pins it to the sites it reaches now. An operator's token is the exception both ways: rotating it leaves it following that person, and another operator may clear its list so it follows them again. Only an operator can act as an operator, so nobody else can do either.
- `site_ids` is locked for a token on itself, like its rules and limits.

### 5. Per site, as before

- **Pause-all** is a site setting. Pausing agents on site A stops every token on A and nothing else.
- **Rate limits** are per token and are counted per site (`agent_calls` stays in the site file).
- **Deny rules and limits** belong to the token, so they apply on every site it reaches.
- **Audit** goes to the site where the call ran, including making, changing and revoking a token.
- **Auto-pause** (three blocked attempts in ten minutes on a site) pauses the token, which narrows it everywhere. The owner and that site's admins are told. Resuming needs the change right in section 4.
- **Token listing** on site A (Settings, Agents; `list_tokens`) shows the tokens that can reach A, plus tokens made on A (so revoked ones stay visible). Each one shows its `site_ids`.

### 6. Sites over MCP

`list_sites` is a shared read. It returns exactly the builder's site switcher list for the person (`sitesFor`). `create_site` is a shared operation for platform operators only, exactly as in the builder. Undo is exempt: it provisions files and an address.

### 7. Migration

Every path that opens a site file links it to its `install.db` (`linkInstall`). On link, each site-file token row with a real hash is copied into `install.db` with `siteIds = [its site]` and the same owner, and the site row's hash becomes `install:<id>` once `install.db` holds that token for that site. So no existing token gains a site.

- **Idempotent:** an id already in `install.db` is never overwritten. A restored older site file cannot un-revoke or widen a token.
- **Import** of a standalone install (ADR 0025) puts each token's row back into the copied site file from the source `install.db`, so the import's id rewriting covers it and the link above moves it, pinned to the imported site.
- **Orphans:** a row whose owner is not an identity is left as it was. It could not sign in before (owner check), and it cannot now.
- **Single-site installs:** same URLs, same tokens, same rights, same errors. Deactivating a person on site #1 also deactivates their identity, so their tokens still get 401. Only on multisite can a person lose one membership and stay active. Their token then gets 403 on that site.

## Consequences

- One token per person works on every site they can open. Each call is authorized by `canOnSite` with their membership there.
- The gate 7 test in ADR 0025 changes meaning. A token for A is still refused at B when the person has no membership on B, or when the token is pinned. A person on both sites can use one token on both.
- Breaking for clients: `list_tokens` on a multisite install can show tokens made on other sites, and a person's new token reaches all their sites unless narrowed.

## Update 17 December 2026: the site list is visible, and creating a site does not widen a token

`get_site`'s `you.site_scope`, and `sitebuilder://you` (the same JSON), says `{ all_sites: true }` when the token follows its owner, or `{ all_sites: false, sites: [{ id, slug, name }] }` when `siteIds` is set. `list_sites` is still the owner's switcher list, not a cut of it. Each entry adds `this_token_can_use`. The builder's own list is unchanged.

`create_site` does not add the new site to the token that created it. The result's `note` and `next_steps` say whether this token can use it. A limited token cannot: the owner adds the site in Settings → Agents, or mints a token for it. The 403 for a site outside the list says the same. An unscoped token can use the new site at once.

Settings → Agents shows each token's reach ("All your sites", or the site names) and says, before minting, which sites the new token will reach. The same screen can narrow that list through the existing `update_token` / `updateAgentToken` path. It offers every site (`siteIds: null`) when the token's `followOwner` affordance says so: your own token, or an operator's token when you can act as them. Any other token keeps a named list on this screen. The list does not say who is an operator.

## Delivery

1. Remove the last token-only gate (done in #180).
2. This record.
3. Move tokens to `install.db`, pinned to their site, with the migration. No behaviour change.
4. Person reach: unrestricted own tokens, `site_ids`, the rules in section 4, listing per site, and the two-site contract test.
5. `list_sites` and `create_site` on MCP.
