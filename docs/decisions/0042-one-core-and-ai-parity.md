# 0042: One core and AI parity

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** the parity half of [0005](0005-rollback-and-approval.md), [0018](0018-agent-gateway.md), [0033](0033-page-ot-stays-gui-only.md), and [0039](0039-core-operations-layer.md) in full

This record is the current statement of 0039. The decisions below are the decisions. They are not a summary that leaves the rest on the superseded record.

The order of work is: close the `update_user` hole; delete dead code; add the role matrix; make `invoke()` call `authorise()`; add the boundary ratchets; add the call context; put the write, undo and audit in one transaction; merge the two HTTP routers; then rewrite one area at a time. PR numbers below are that order. PR 1 landed as #289.

## 1. One source of truth

**Today.** `invoke()` at `server/services/agent/operations.ts:2220` parses and dispatches. The legacy path does not call `can()` or `authorise()`. The GUI branch (`:2234`) uses `runGui` and `guiInput`. The chat branch (`:2243`) uses `runChat` and `chatInput`. The token branch (`:2253`) checks a read-only token, deny rules and rate limits, then calls `run`. `edit_site_part` is the exception: `invoke()` delegates it to `server/services/ops/`, which calls `authorise()` ([0052](0052-code-layers.md)). Rights are checked inside services and handlers. `update_user` is the exception that #289 closed: `updateUser` in `server/services/users.ts:89-90` refuses a caller who lacks `users.manage`, whichever door reached it. That check is in the service, not in `invoke()`. There is no `server/services/policy/`.

**Target.** All business logic and authorisation live in the service layer behind `invoke(op, input, principal)`. Nothing else decides rules. `invoke()` over one operation registry is the only entry point. It validates the input against the operation's one schema, calls `authorise()`, executes, and writes undo or audit in the same transaction. Nothing else may reach a service that writes. Plan PR 4 makes `invoke()` call `authorise()`. Plan PR 7 puts the write, the undo record and the audit row in one transaction.

An operation is one definition: one input schema, one right, one `execute` (or `prepare` outside the transaction and `commit` inside it), one undo kind, one audit record and one result. Clients differ by transport. When two clients need different inputs, they are two operations, and both are on every door. The builder's whole-document save becomes `replace_brand`, beside `edit_brand`. A surface limit (`surfaces`) names the ADR that allows it. Wire names are snake_case. The operation's code may read the caller's identity id. It never reads a role or the operator flag. A target found while running goes through `requireTarget`, which throws the policy's refusal.

The right is one of: a rung of the ladder, `self` (the caller's own rows), or `public` (no right). Target rules are a closed list in the policy module, never in a handler: a right that depends on the input, a role ceiling, not-self, operator-only, owner-or, token reach, a deny scope, and the access invariants (no site role on an operator, and an operator remains). A refusal comes before any lookup or write.

`resolvePrincipal` is the only builder of a principal. `authorise` is the one decision, in this order: the identity is active and has a membership, or is an operator; narrowing (a read-only token on a write, deny rules, the site list, pause, the token's rate budget, chat focus); the access invariants, which bind operators too; the operator flag; the ladder; the target rules. `capabilities` replaces `canCallOperation`, `canCallAsActor` and the hand-kept `operationRight` table, so listing and calling use the same declared right. `ACTIONS` in `shared/roles.ts` stays as data.

`invoke()` gives the operation a call context: the operation name, the principal (channel and token id, never the secret), the reason and a request id. `audit()` reads those from the context. The audit channel is derived from it: `gui` stays `gui`, `chat` becomes `ai`, `rest` and `mcp` become `token` (or `oauth` for an external login), and `system` stays `system`. The door itself goes in the row's details. Plan PR 6 adds the call context.

The core is three things: operations, the policy module and the domain services. The policy module decides who may. An operation decides what happens and in what order. Domain services hold the rules about data. Clients make no decision.

A principal carries an identity id (null only for the system principal), the site, the stored role (kept for an operator too), the operator flag, narrowing, a channel (`gui`, `chat`, `rest`, `mcp` or `system`), an optional token id and name (never the secret), and an optional assistant session id. Narrowing is a token (read or draft, deny rules, an optional site list) or chat focus (one target). A write is level `draft`, `decide` or `manage`. An operation may name aliases, a deny action, a per-channel redact (the alert address, shown as origin or omitted), and a publish budget that counts against a token's publish limits. Audit `changes` hold only names listed in the operation's audit fields.

Code lands as `server/services/ops/` (define, invoke, the registry, one file per operation), `server/services/policy/`, `server/services/people/`, `server/services/tokens/`, `server/services/mail/`, `server/services/audit/`, domain services that call no `can()`, `server/repos/` for queries, and `server/adapters/{rest,mcp,chat}/`. `app/` and `scripts/` are clients. `server/services/agent/` moves as each area is rewritten. There is no rename-only pull request. [0052](0052-code-layers.md) amends the layout in this paragraph: one file per operation rather than one file per area, and the repos layer.

## 2. Every client uses that one path

**Today.** The GUI, chat, MCP and agent REST each have a branch inside `invoke()`, and the GUI and chat branches skip the token checks. Kit apply writes by importing services (`server/services/kits/apply.ts` imports `editBrand`, `applyPageOps`, `uploadMedia`, `createPage` and the publish helpers). Jobs are rows claimed in `server/services/jobs.ts` and run as services, not as a principal through `invoke()`. There is no product CLI that calls the API. `packages/create-skewstone-plugin` is a file tool, not a client of the registry. Install, seed and the demo golden are not `invoke()` calls as a system principal.

**Target.** GUI, REST, MCP, the CLI, jobs and kit apply all go through `invoke()`. The GUI is a client of the API like any other, with no private shortcuts: no `runGui`, no `guiInput`, no camelCase body, no omitted `reason`. It sends the same snake_case bodies REST takes, shows controls from `capabilities` and from each item's `affordances`, and never imports `can` or reads the operator flag to decide. Plan PR 8 is the one router. Plan PR 18 is the browser. Plan PR 19 is kit apply. Plan PR 20 is the CLI and the bootstrap tools.

Jobs run effects an operation queued, as the system principal. They are not a way into an operation that skips `invoke()`. Install, seed and the demo golden call `invoke()` as the system principal. File-level tools that call no service, such as backup restore and the migrations, run with the builder stopped and stay on an allowlist.

## 3. REST and MCP are thin adapters

**Today.** Two HTTP APIs are mounted: the builder under `/api/v1` and the agent REST door under `/agent/v1`. MCP is JSON-RPC over HTTP at `/agent/mcp` (`server/routes/agent/mcp.ts`), and `handleRpc` runs in process. Bearer calls bypass Cloudflare Access only on `/agent` (`server/middleware/00.access.ts:9-12`), and only when `SITEBUILDER_AGENT_ACCESS=bypass`. GUI bodies and agent bodies differ. Six read pairs are two implementations of one read: `list_agent_changes` and `list_changes`, `get_agent_change` and `get_change`, `preview_agent_change` and `preview_change`, `list_templates` and `list_page_types`, `embed_screen` and `list_embeds`, `get_site_part_doc` and `get_site_part`.

**Target.** REST and MCP are thin network adapters on the same server.

- One REST API is the only HTTP API. It is generated from the registry, one endpoint per operation, the same body and the same error shape for every caller. The builder's `/api/v1` routes and the agent REST door merge into one router. GUI-specific handlers are deleted as each area moves (plan PRs 8, then 9 to 17).
- A request carries a bearer token or a session cookie, one or the other, never both. A cookie request also passes the CSRF origin check.
- Every caller sends snake_case JSON. Read results carry `affordances` for rules about one item, computed in the core, so the browser can say why without deciding.
- The six twin reads merge. The GUI uses the same operations. Old names stay as aliases (section 8).
- MCP is JSON-RPC over HTTP, or over stdio, at `/mcp`. The adapter calls `invoke()` directly in process with the token's principal. It never calls our own REST API over HTTP, so there is one auth check, not two. It frames JSON-RPC, builds `tools/list` from `capabilities()`, and adds the untrusted-content notice as framing. A remote MCP server, if one is ever needed, is a REST client of this API. The one way in is `invoke()`, whether or not there is a network hop.
- The CLI is a token-authenticated REST client of that same API. Its audit rows are `token` rows.
- The assistant adapter runs in process, resolves aliases, and fills the bound target's id from the session.
- The only other HTTP endpoints are transport the registry cannot carry: sign-in and its steps, binary file streaming, OAuth callbacks, the assistant's event stream, and health. The MCP endpoint is MCP, not a second API.
- Routers are merged. A REST handler or an MCP tool may decode, call `invoke()` and encode. It may not declare a schema for business fields, call `can()`, read a role or the operator flag, touch the database, or pick defaults.

**Tests, once the target is built.** A missing check fails CI. The counts of today's offenders may only go down. [0052](0052-code-layers.md) amends the next sentence: ESLint holds the boundary rules, and `eslint-suppressions.json` may only shrink. `tests/api-v1-thin-adapters.test.ts` keeps the check ESLint cannot make, that a handler calls `invoke()`, plus the transport allowlist. Plan PR 3 is the role matrix. Plan PR 5 is what remains of the boundary ratchets after 0052.

| Rule | Test |
| --- | --- |
| `invoke()` calls `authorise()` for every operation. A principal without the right is `forbidden` before any lookup or write, on every door | `tests/architecture/role-matrix.test.ts` |
| The same allow or deny for a publisher, an editor, an admin and an operator, as a person and as a token, on every door, agreeing with `capabilities()` where the right does not depend on the target | the same file |
| One input schema, one `execute` (or `prepare` and `commit`), a declared right; writes declare undo and audit; a surface limit names an ADR; each documented example parses | `tests/architecture/registry.test.ts` |
| Only `server/services/policy/**` calls `can`, `canOnSite`, `atLeast` or `effectiveRole`, compares roles, or reads the operator flag. `ACTIONS` in `shared/roles.ts` stays data | `boundaries/element-types`, `no-restricted-syntax` ([0052](0052-code-layers.md)) |
| The only route files under `server/api/**` and `server/routes/**` are the generated REST router, the MCP endpoint and the transport list | plan PR 8, then the same ESLint rules |
| Adapters only decode, call `invoke()` and encode. They, the middleware, `server/adapters/**` and `app/**` do not import `server/db/**`, `drizzle-orm` or the domain services, and do not call `.prepare(` | the same ESLint rules. `tests/api-v1-thin-adapters.test.ts` still requires `invoke()` |
| No write path bypasses `invoke()`, kit apply and the CLI included. `scripts/**` imports nothing from the server except the bootstrap tools and the file-level allowlist | plan PRs 19 and 20. Script imports of the server are in the 0052 suppression baseline until then |
| Only `server/services/audit/**` inserts into `audit_events` | plan PR 7 |

## 4. `authorise()` on every operation

**Today.** The legacy path of `invoke()` authorises nothing. `can()` is called from services and handlers. `edit_site_part` goes through `authorise()` ([0052](0052-code-layers.md)). The only `can()` call in `operations.ts` outside that scattering is at line 1867, which is not inside `invoke()`. `update_user` is fixed in the service (#289), as above.

**Target.** `invoke()` calls `authorise()` for every operation, for every principal. The role-matrix test fails CI when a check is missing. Plan PR 4.

## 5. AI

There is no AI-only rulebook. A person, the builder assistant and an agent token reach the same operations and are allowed or refused by the role of the person ([0005](0005-rollback-and-approval.md), [0043](0043-access-roles-and-tokens.md)).

An assistant session is bound to one target and to that task's tools. `checkToolCall` in `shared/ai-tasks.ts:68` refuses a tool outside the task list and a target other than the one the session was opened for. The comment at `shared/ai-tasks.ts:38-43` says that binding is focus, not a permission. The app starts `page_edit` only. `template`, `brand_design`, `new_page` and `alt_text` are task types with no screen; they are dropped (section 8).

Content edits are drafts until publish ([0018](0018-agent-gateway.md): drafts by default). Publish is allowed by the role, for a person and for a token the same way. Page OT (`apply_page_ops`, `undo_page_op`, `list_page_ops`) stays GUI-only (`GUI_ONLY_OPERATIONS` at `operations.ts:1990`, [0033](0033-page-ot-stays-gui-only.md)). The assistant and a token edit a page through the block operations.

A token acts as its owner and can only be narrowed. Expiry defaults to 90 days unless "never" was chosen at mint time. The rule is [0043](0043-access-roles-and-tokens.md). Deny rules, rate limits and auto-pause are narrowing, and they apply to every channel that carries them.

Jobs and bootstrap do not run as the system principal. They call services, as section 2 says.

### Today

No operation refuses to run until a different person confirms it. The server does not enforce that. Two pieces of text still tell the model to get one: the guidance in `server/services/agent/mcp-docs.ts` ("let the person confirm (good practice, not enforced)") and `HINT_DELETE` in `operations.ts`, which the delete tools repeat.

`confirmOrigins` is a second call. `installPluginArchive` in `server/services/plugins/install.ts` returns `needs_origin_confirm` and writes nothing until the same caller sends `confirmOrigins: true`. The origins are stored on the plugin row as `cspJson`. The `plugin.installed` audit detail records the plugin id, version, trust, status and content hash, and not the origins.

Those origins are enforced for browser loads. `render.ts:renderPluginBlock` adds the plugin's img, font, frame, connect and script origins to the page, and `render.ts:buildCsp` emits `default-src 'self'` plus that list. nginx serves it as the page's Content-Security-Policy. There is no fetch proxy and no server sandbox: the server does not run package code. A settings-driven head link passes `headLinkAllowed` (`shared/plugins/manifest.ts`) on save and at render (#292). It must be a site path, the site's own origin, or a declared origin: `headSettingIssues` in `savePluginSettings` (`server/services/plugins/lifecycle.ts`) refuses anything else, and `emitPluginHead` (`server/services/render.ts`) omits an older saved value that fails. `change_domain` with `change: "confirm"` is the operator marking DNS as verified (`server/services/multisite/domains.ts:confirmDomain`). That is an operator-only operation, not a confirmation step. `remove_plugin_data` is a confirmation step: it refuses unless `confirm` is the phrase "remove plugin data" (`server/services/plugins/lifecycle.ts:removePluginData`).

Site deletion is not a soft delete kept for 30 days. There is no `delete_site` operation. `discardSite` in `server/services/multisite/sites.ts` sets `sites.status` to `deleted`, writes `deleted_at`, deletes the site directory, and keeps a slug tombstone. It runs when a site that had already gone live is discarded, for example a kit apply that fails after `provisionSite` returned. A provision that fails before the site is usable, and a stuck `provisioning` row, use `abortFailedProvision`: the directory and the sites row are removed and the slug is not tombstoned, so the same address can be tried again. Neither path is an operator action, neither has a 30-day window, and neither writes an audit row. `bin_cleanup` in `server/services/worker-handlers.ts` is not built. Page delete and media delete already bin the row (`deletedAt`) and record a snapshot undo. The files stay because the purge is not built.

Every mutating operation declares `draft`, `snapshot` or `exempt` (`tests/agent-undo-policy.test.ts`: 35 draft, 37 snapshot, 30 exempt, none missing). The rows below are the site-data writes that cannot be undone, or that skip `invoke()`. User-level and credential writes are listed at the end so the scope in [0044](0044-undo-and-audit.md) is visible. Plan PR numbers are the architecture review on #287.

| Path | Writes | Undo / audit today | Fix |
| --- | --- | --- | --- |
| `scripts/publish-kit.ts:publishKitSnapshot` | A new site row, a user, then kit apply | No undo row. `createSite` writes no audit row | `invoke()` as the system principal. Plan PR 19 |
| `server/services/kits/apply.ts:applyKit` | Settings, site parts, embeds, media, pages, plugins, a publish | No undo row. Services that audit do (`settings.updated`, `page.created`, the publish audits) | Same path. Plan PR 19 |
| `server/services/worker-handlers.ts` `publish` → `publish.ts:createPublishHandler` | Release files, the release row, live pointers | No undo row on the job. Audit as `system` (`page.published` and the other publish actions) | The operation that queued it already has snapshot undo (`publish_page`, `publish_site_part`, `publish_brand`). The handler stays that effect. Plan PR 14 |
| `worker-handlers.ts` `media_renditions` → `media.ts:createMediaRenditionsHandler` | Rendition files | No undo row, no audit row | Derived from the media row. Undoing is binning that media. Plan PR 15 |
| `worker-handlers.ts` `agent_media_import` → `agent/media.ts:createMediaImportHandler` | A media row and its file | No undo row. Audit `agent.media.imported` | Snapshot undo, the same kind as `upload_media`. Plan PR 15 |
| `worker-handlers.ts` `bin_cleanup` | Not built (`skipped`) | Neither | The purge after 30 days. It is not a second undo |
| `scripts/seed.ts` | Site, user, templates, parts, pages, embeds | No undo row. Audit only where the called service writes one. `createSite` does not | `invoke()` as the system principal. Plan PR 20 |
| `scripts/demo-golden.ts` → `demo-golden.ts:buildDemoGolden` | Two kit sites, through `applyKit` | Same as kit apply | Plan PR 20 |
| `scripts/showcase/seed-base.ts`, `scripts/showcase/seed-before.ts` | The same golden builder | Same as kit apply | Plan PR 20 |
| `scripts/showcase/design.ts`, `scripts/showcase/landing.ts` | Brand, parts, pages, media, publishes, through the services | No undo row. Audit where the service audits | Plan PR 20 |
| `scripts/republish.ts` → `publish.ts:rebuildPublishedSite` | A new release of the live pages | No undo row on the script. Audit `site.rebuilt` when the job runs | The files are reversible with `rollback_site`. `rebuild_site` queues that job through `invoke()`. The script republishes one site, or every active site, from `sites/<id>/` with the builder stopped |
| `scripts/site.ts` `create` → `site-templates.ts:provisionFromKit` | A new site from a kit | No undo row. `provisionSite` inserts its own `site.created` audit row | `invoke()` as system. Plan PRs 19 and 20 |
| `scripts/site.ts` `import` → `multisite/import.ts:importSite` | A copied site database | No undo row. Its own `site.imported` audit insert | Stays on the allowlist. The builder is stopped and the copy is the database `invoke()` would write into |
| `scripts/backup.ts` `restore` → `backup-restore.ts:restoreBackup` | Replaces the site files and the database | No undo row | Stays on the allowlist. Restore runs with the builder stopped and replaces the database the operations write to. It is the recovery path |
| `scripts/backup.ts` `run` | A backup copy | Does not change site content | Not a site-data write |
| `server/db` migrations and `install-migrations.ts` | Schema, and sometimes the shape of a stored document | No undo row, no audit row | Stays on the allowlist. They run as the database opens, before a principal exists. A rewritten document is so new code can read old rows (0040 expand and contract), not a person's action |
| `scripts/install.ts` | The compose directory and `.env` | Not the site database | Install bootstrap. The seed that follows is plan PR 20 |
| `scripts/install-db.ts` | Copies the one site into `install.db` | No undo row | One-time copy that builds the database. Same reason as import |
| `scripts/demo-sweep.ts` → `demo-sandbox.ts:runDemoSweep` | Deletes expired demo sandbox directories | No undo row, no audit row | Throwaway copies. The golden is the source. Stays outside `invoke()` |
| `scripts/edge-config.ts` | `sites.conf` from `install.db` | Not site content | A derived edge file |
| `server/api/v1/demo/reset.post.ts` → `resetDemoSandbox` | Replaces a demo sandbox from the golden | No undo row | The golden is the source. Stays outside `invoke()` |
| `admin-operations.ts:delete_page` | Bins the page (`deletedAt`) and takes it offline | Snapshot undo. Audit `page.binned` | Already reversible. `bin_cleanup` purges the bin after 30 days, and that job is not built |
| `admin-operations.ts:delete_media` | Bins the media row. Files stay | Snapshot undo. Audit `media.binned` | Already a soft delete. The 30-day purge is `bin_cleanup`, not built |
| `admin-operations.ts:change_domain` | Domain status and role, and the edge config | Exempt. No undo row | Snapshot the domain row. DNS at the registrar is outside the app. Plan PR 14. `confirm` and `fail` stay operator-only |
| `plugins/install.ts:installPluginArchive` | The plugin row, including `cspJson`, and its files | Audit `plugin.installed` omits the origins. A non-operator with origins gets `needs_origin_confirm` and a second call | Drop `confirmOrigins`. Role decides the one install. Write the origins on the audit row. Plan PR 13. The settings-driven head link check is #292 |
| `admin-operations.ts:create_site` | A new site | Exempt. `provisionSite` inserts `site.created` | The undo is operator-only `delete_site`, kept for 30 days. Plan PR 14 |
| `multisite/sites.ts:discardSite` | `status = deleted`, and the site directory is removed | No undo row, no audit row | Not an operation today. Target is operator-only `delete_site`, directory kept for 30 days |
| `admin-operations.ts:remove_plugin_data` | Hard-deletes `plugin_settings` after the phrase | Exempt. Audit `plugin.data_removed` | Drop the phrase. Soft delete, purged after 30 days. Plan PR 13 |
| `admin-operations.ts:rollback_site` → `publish.ts:rollbackSite` | The release symlink and the database pointers | Exempt. Audit `site.rolled_back` | Already reversible: roll forward to a later release. A page comes down with `unpublish_page` (snapshot undo). There is no separate unpublish of the whole site |
| `operations.ts:import_media` | Queues `agent_media_import` | Exempt | The imported media gets the `upload_media` snapshot. Plan PR 15 |
| `operations.ts:start_page_brief`, `answer_page_brief` | Interview rows | Exempt, because the charge cannot be recalled | The stored brief can be deleted. The charge cannot. Plan PR 16 |
| `operations.ts:checkpoint_page`, `add_review_comment` | A version note, a comment | Exempt. Audit `page.checkpoint` for the checkpoint | They do not change the published page. They stay as history |
| `admin-operations.ts:write_secret` | Secret ciphertext | Exempt. The prior value is not restored | None needed. One-way by design, audited. The name and who, never the value |
| `invite_user`, `update_user`, `update_token`, `create_token`, `revoke_token`, `rotate_token`, `reset_user_totp`, `set_agents_paused`, `disconnect_google_mail`, `disconnect_xai_login`, `revoke_preview_link`, `revoke_all_preview_links`, `create_backup_key` | Users, roles, the operator flag, tokens, credentials | Exempt. Those services audit | User-level and credentials. Role decides. They need not be reversible |
| `multisite/sites.ts:removeMember` | Sets a membership to `removed` | Not called from anywhere | No live path. Removing a person from a site is not built. When it is, it is user-level: audited, not reversible |

`server/services/jobs.ts:runJobsOnce` only claims a job row. `send_email`, `purge_cache`, `agent_webhook` and `backup` do not change site content. `run_checks` and `render_preview` are not built. The other scripts write generated source or docs and do not touch the site database: `docs-site-gen.ts`, `fonts-gen.ts`, `plugin-keygen.ts`, `plugin-pack.ts`, `plugin-repo-build.ts`, `plugin-sign.ts`, `regen-golden.ts`, `site-quality-manifest.ts`, `site-quality-serve.ts`, `soul-default.ts`, `agent-docs.ts`, `audit-mcp-tools.ts`, `changelog-release.ts`. `scripts/agent-token.ts` and `scripts/reset-2fa.ts` write tokens and two-factor state. Those are user-level: audited by the services they call, not reversible.

The 33 `server/api` routes that do not call `invoke()` are sign-in, file streaming, OAuth callbacks, the assistant session stream, health, previews, and the demo reset above. The rest of `server/api` calls `invoke()`, so a write there is reversible only when that operation's undo kind says so.

### Target

Spencer, 15 Dec 2026. No confirmation steps anywhere. Access is decided by role only. Some operations are operator-only, and deleting a site is one of them. It makes no difference whether the caller is a person or an agent. The risk that an agent is tricked into something its role allows is accepted.

The safety net is reversibility, and it covers site data only: content, pages, blocks, brand, media, menus, settings, domains, the site itself and publishes. Every site-data action is reversible, through undo or, for a large delete, a soft delete kept for 30 days, and every action is written to the audit log. Secrets are an exception to that reversibility. Global and user-level commands, such as removing an operator flag, need not be reversible. Role alone controls them, and they are still audited.

The guidance and the tool hints that tell the model to get a person's confirmation (`server/services/agent/mcp-docs.ts`, `HINT_DELETE` in `operations.ts`) are removed or reworded so they do not imply a confirmation step. The phrase on `remove_plugin_data` goes. Site deletion is operator-only `delete_site`, a soft delete kept for 30 days. It is not that today: see `discardSite` above.

Spencer, 15 Dec 2026. A plugin's outside origins are part of the install request itself. They are enforced at runtime, so the plugin cannot reach anything else, and they are written on the audit row. Role alone decides the install. There is no second call. Uninstall stops later calls and cannot recall anything already sent, so the enforced list is the safety net, not a confirmation.

Spencer, 15 Dec 2026. `bin_cleanup` keeps binned pages and media for 30 days. The same 30 days applies to a soft-deleted site and to `remove_plugin_data`.

Spencer, 15 Dec 2026. `write_secret` is a one-way overwrite. Keys are normally being rotated, and the old value must not be kept, so it is not reversible and no prior ciphertext is retained. It is credential-level, an exception to site-data reversibility. Role controls it. The audit row records the name and who, never the value.

The session binding becomes chat-focus narrowing in the policy module (plan PR 17). The session stays bound to one target and to that task's tools. Jobs and bootstrap run as the system principal (plan PRs 19 and 20). Token rules stay as 0043 states them.

## 6. What stays

- Page OT stays GUI-only. It is a surface limit that names 0033.
- Undo kinds stay as [0044](0044-undo-and-audit.md). Site data is reversible. Secrets are the exception. User-level and global commands stay exempt and audited. Undo is recorded in the write's transaction (plan PR 7).
- Operation docs and the error catalogue stay. Hints that tell the model to get a person's confirmation do not (section 5). The untrusted-content notice is MCP framing.
- Content is validated in the domain service (`applyPageOps` and the block schemas, [0047](0047-content-model.md)).
- Token deny rules, rate limits and auto-pause stay. They are narrowing.

## 7. Rejected alternatives

- **A separate agents API**, as `/agent/v1` is today. Two APIs grow two handlers and two input shapes for one operation, which is the second rulebook 0005 rules out.
- **MCP calling our own REST API over HTTP.** That adds a network hop, a second encoding and a second sign-in to a call that never leaves the process. The one way in is `invoke()`, and an in-process call already goes through it.
- **A policy gate that keeps a handler per client.** It closes the `update_user` hole and still leaves a schema, a default and an audit row per door. That is plan PR 4, not the end state.
- **Services as the core, with the registry only documenting them.** Authorisation stays a convention per function. `updateUser` had no check until #289.
- **A middleware pipeline per operation.** An operation could leave out or reorder a step. The pipeline is fixed and driven by declared data.
- **An external policy engine (OPA or Cedar).** Target rules need data only the app has. 0035 already chose an in-process module.
- **Replacing the registry with tRPC or OpenAPI code generation.** The registry already generates the OpenAPI file, `tools/list` and the tool reference, and MCP needs per-tool guidance those tools do not model.

## 8. Decided questions (15 Dec 2026)

Spencer settled the wire format (snake_case for every caller), the router merge (one REST API, the only HTTP API), and the twin tools (they merge). He decided the rest on 15 Dec 2026:

1. **Alt text.** Not required at upload on any door. Required where an image is used: an image block needs alt text or an explicit decorative mark, or block validation fails, so the page cannot publish. One rule for every door.
2. **The one API's address, aliases and Cloudflare Access.** Registry paths go under `/api/v1` (and `/api/v1/s/<slug>/` for other sites). `/agent/v1` and the retired twin tool names stay as aliases for one release; plan PR 21 removes them. The Cloudflare Access bypass must not be widened to all of `/api/v1`. Cookie-authenticated GUI calls stay behind Access; the bypass is scoped to bearer-token requests or a narrow path. The exact Access change is shown to Spencer and approved by him before anything touches Cloudflare, at plan PR 8. Access policies match on path and hostname, not on the `Authorization` header, so the options at plan PR 8, with no choice among them, are: (a) a narrow bearer-only path prefix; (b) a bypass where the app still verifies the Access JWT (the `CF_Authorization` cookie) on every cookie-authenticated request; (c) a separate API hostname that refuses cookies.
3. **Assistant tasks.** Drop the four task types nothing opens: `template`, `brand_design`, `new_page`, `alt_text`. Agents do those jobs through normal operations. [0012](0012-ai-panel-screens-v1.md) is amended to match. The code removal is a later PR.
4. **Missing screens.** Remove the Memory and notifications routes and correct the chat text that mentions them. Forgot password is removed for now and built with mail ([0045](0045-mail.md)). Code is a later PR.
5. **Idempotency keys.** Yes, for create, mint, invite and publish, as plan PR 22.
6. **Audit reason.** `reason` is required on every door. The GUI fills it from the person's action (for example "Saved header in the site-part editor"). That matches the no omitted `reason` rule in section 2.

## Consequences

- One place decides. One schema per operation. One audit row per write. Undo is recorded with the write. A new operation cannot ship without a right, an undo kind and an audit record. The browser shows only what the server allows. Merging the six twins makes the tool list shorter. The core `tools/list` is unchanged, and the 128k budget test stays.
- The cost is the plan's pull requests, about twenty, with the 0035 to 0038 steps between them. The GUI changes its bodies to snake_case and its paths to the registry's. About 135 builder route files go. `docs/14-api.md` and the gateway REST docs become one REST reference.
- The risk is a handler that allowed more than its declared right starts refusing when the gate lands (plan PR 4). The role matrix lists every such case first. Merging the routers moves where bearer calls arrive (section 8). Content is the largest change (plan PR 16).
- Who may do what is [0043](0043-access-roles-and-tokens.md). Undo and audit are [0044](0044-undo-and-audit.md). Mail is [0045](0045-mail.md).
- Callers of `/agent/v1` and of the twin names move during the alias period (section 8).

## Amendment, 16 December 2026: the app's own auth is the boundary; `/agent` stays

This amends section 8, item 2, and section 3 where it says there is one REST API and the routers merge.

- **Decision.** The app's own auth is the security boundary. Cloudflare Access is an optional extra layer that an operator may put in front. It is never a dependency.
- **Why.** Skewstone is a product other people install, and most of them will not run Access. The app must stand on its own, with nothing in front of it.
- **Two doors, one router.** One generated router is mounted at both prefixes, and the auth rule is decided by the path:
  - Plan PR 8's row says the old paths stay as aliases. Read that as: the generated router answers at `/agent/*`, and the hand-written agent REST door goes.
  - The token door stays at `/agent/*` permanently: `/agent/v1`, `/agent/mcp` and `/agent/s/<slug>/...`. It accepts bearer tokens only and ignores cookies.
  - `/api/v1/*` accepts the session cookie only, with the CSRF check, and refuses a bearer token with 401.
  - `server/middleware/00.access.ts` judges the original path, before any rewrite.
- **`/agent` is permanent.** Section 8, item 2 said `/agent/v1` stays as an alias for one release and plan PR 21 removes it. Withdrawn: `/agent/v1` is the token door, not an alias. Plan PR 21 still retires the last builder routes and the retired tool names.
- **Access, where an operator uses it.** The documented pattern does not change: an Allow application on the whole builder host, plus a Bypass application on `<builder host>/agent` only. Plan PR 8 needs no Cloudflare change, and nothing in it may widen that bypass.
- Plan PR 8 ships API and MCP contract tests on the new paths. The old paths still answer. A cookie session on `/agent/*` is refused. A bearer token on `/api/v1/*` gets 401. A cross-site write to `/api/v1` without a valid CSRF check is refused.

## Update, 17 December 2026: alt text on a use

Section 8, item 1 still holds: alt text is not required at upload, and a use with no description cannot publish. A use with no alt of its own takes the library photo's alt text and decorative flag when the page is checked and when it is rendered. A use that sets its own alt text keeps it. The focal point is not stored on the use. It stays on the photo, and every use keeps that point in view.
