# 0018: Agent gateway: one REST API and one MCP server; a token acts as its owner

- **Status:** Accepted. Access is the only rule ([ADR 0005](0005-rollback-and-approval.md)); the original "rules decide what goes live" design is superseded by the amendments below. Updated 2026-11-20 (phases 0 to 3 built).
- **Date:** 2026-11-20
- **Superseded in part by:** [0031](0031-person-scoped-tokens.md): a token belongs to a person in `install.db` and can reach every site they can open, optionally narrowed to some of them. [0032](0032-credential-actions-follow-role.md): two-factor reset and the backup key are ordinary operations, authorized by the role. The 11 Dec note that they stayed GUI-only is the hold this replaces. [0054](0054-publish-queue-and-volume-alerts.md): the hourly and daily publish refusals are gone; volume raises an alert.

## Context

People want to say "take this link down" or "add our analytics provider to the privacy policy" to an AI assistant, at any hour, and have it happen on the site. The builder already has everything an AI needs to do that safely: drafts, versions, approval pinned to a version, releases and rollback, and an audit log. What it lacked was a door that is not a browser session.

Three things made this a decision rather than a feature:

1. **An AI can be wrong, and can be fooled.** Text it reads (a page, a form entry, an email) can try to instruct it. Whatever it is told, the server must be the thing that says no.
2. **Approval was designed for people.** ADR 0005 says editors cannot approve their own work. An agent acting for an admin at 3am needs a narrow, explicit way to publish without a second person.
3. **Cloudflare Access cannot sign in an AI connector** (ADR 0007). The builder host sits behind it.

## Decision

**One gateway, two doors.** A single operation table (`server/services/agent/operations.ts`) defines every tool: its name, REST route, input schema, handler and written documentation. It feeds the MCP server at `/agent/mcp` (streamable HTTP, stateless, JSON replies), the REST API at `/agent/v1`, the OpenAPI file and the generated tool reference. They cannot drift because there is one source.

**Drafts by default.** Every edit tool saves a draft inside a *change* (a titled set of edits across pages and site parts, with the agent's stated reason). Nothing is live until the change is published. The agent can ask for a preview that returns the exact diff and what the rules would do.

**Rules per token decide what goes live.** A token carries rules: which actions (`edit_text`, `remove_link`, `add_link`, `edit_sections`, `edit_page_details`, `create_page`, `edit_menu`, `edit_banner`, `undo_change`), on which targets (page types, address globs, header/footer/menu/banner), with which result (`publish`, `review`, `deny`) and limits (sections, words, new links, link domains, per hour). The decision is a pure function (`shared/agent/rules.ts`), table-tested. A change publishes by itself only if every part of it is covered by a publish rule whose limits hold. There is **no partial publishing**.

**Decision order, fixed and documented:** a matching deny rule refuses; then the *floor* (below) forces a person; then always-allow; then per-action publish rules; anything else goes to review.

**Superseded 2 Dec 2026: the floor and the never-list are gone.** See the amendment below and [ADR 0005](0005-rollback-and-approval.md). What follows is the original design, kept for history.
- Never-list, refused even as a draft: `DonationEmbed` and `Embed` sections, the props `embed`, `source` and `campaignId`; and everything outside page content (theme, users, tokens, secrets, code and scripts, and settings other than the AI personality). `update_soul` proposes a new personality and a person applies it. Other settings still have no tool.
- Floor, always a person even with always-allow: the change touches a money section (`ImpactTiers`, `DonationProgress`, `MatchBanner`); the page or part has someone else's unpublished work; the standard submission checks fail.

**Always-allow** is a per-token switch for an emergency window. It needs the site name typed and the admin's password, lasts one to seven days or is **permanent** (no end date, added in the 20 Nov 2026 update), and never covers the never-list or the floor. Deny rules still win.

**Approval by rule is a first-class, visible event.** When a rule publishes, the review is approved by `agent:<token id>` with the rule named in the decision comment, the release is not marked self-approved by a person, the audit action is `review.approved_by_rule`, and the owner and admins are notified with the diff.

**Tokens** are random 256-bit secrets starting `sbt_`, stored only as a SHA-256 hash, shown once. A token has an owner (an admin), an access level (`read` or `draft`), rules, rate limits, an optional expiry and IP allow-list, and can be paused, revoked or put in always-allow. A token acts as its owner but cannot manage tokens, users or settings, and cannot do anything a rule or the never-list forbids. It may propose the AI personality; a person must approve that, and a deny rule with actions * refuses the proposal. There is one kill switch for all agents.

**Safety nets.** Per-token rate limits (defaults 120 reads and 30 edits a minute, 10 publishes an hour and 30 a day) kept in SQLite. The publish refusals are superseded by [ADR 0054](0054-publish-queue-and-volume-alerts.md): ordinary volume is not refused, and crossing the hourly number raises one alert. Three blocked attempts (deny rule, forbidden; the never-list was removed 2 Dec 2026) in ten minutes pause the token and notify the owner. Every blocked attempt is audited. An agent cannot edit a page that is waiting for a person's approval (that would withdraw their review).

**Undo.** `undo_change` rebuilds the pre-change content as a new change that goes through the same rules (so a token needs an `undo_change` rule to undo by itself). It is refused if anyone has published over the change since. An admin can undo any agent change in one call (`POST /api/v1/agent/changes/:id/undo`); that publishes at once and is not held to the token's rules.

**Off by default.** The routes answer 404 unless `SITEBUILDER_AGENT_GATEWAY=1`. The gateway never reads cookies and never accepts a browser session; the admin screens' API (`/api/v1/agent/*`) is the other way round and only accepts a signed-in admin.

19 Dec 2026. The gateway is on by default; set `SITEBUILDER_AGENT_GATEWAY=0` to turn it off. Unset or `1` is on. Tokens, OAuth, demo-mode Host checks and the Access bypass rule are unchanged.

**Cloudflare Access.** The agent paths live under `/agent/`. Access cannot sign in a connector, so either give that path a Bypass policy in Cloudflare (a second Access application for `<builder host>/agent` with a Bypass, Everyone policy; the more specific application wins) and set `SITEBUILDER_AGENT_ACCESS=bypass` so the in-app Access check also lets `/agent/` through, or serve the gateway on its own hostname. The bearer token, the rules, the rate limits and the audit log are then the only protection for that path, which is why they are strict. Details are in [agent-gateway.md](../agent-gateway.md#cloudflare-access).

**Documentation for the AI is part of the interface.** Each tool carries a description with what it does, when to use it, when not to, preconditions, whether the effect is draft or live, who is permitted, what it returns and how its errors are recovered from. Every input field has a description and the examples are validated by tests. The MCP server also sends server instructions and offers resources (guides) and prompts (step-by-step recipes). A test fails if the generated reference in `docs/` is stale.

## Alternatives considered

- **Give the AI the builder's own session.** Rejected: all-or-nothing, no per-task limits, and tied to a person's browser login.
- **Let an agent publish whatever its token allows, with no floor.** Rejected: money sections and other people's unpublished work are exactly where a wrong, fast publish hurts most.
- **Infer the action from the diff** (is this change "just text"?). Rejected for v1: each tool declares what it does, which is simple to explain and test. The diff still supplies the numbers for the limits.
- **A separate tool server from the app.** Rejected: it would need its own database access and copy the service rules. The gateway is a thin layer over the services.
- **OAuth first.** Deferred to phase 4, and on 20 Nov 2026 Spencer confirmed bearer tokens are fine for now. A static bearer token already works for clients that can send a header (Claude Code, Cursor, MCP Inspector, scripts, Claude connectors that have request headers enabled).

## Consequences

> **Historical (pre–2 Dec 2026).** Superseded by [ADR 0005](0005-rollback-and-approval.md) (access is the only rule) and later amendments below: approval-by-rule is gone; agents with the owner's rights can unpublish and delete; deny rules only narrow.

- A new path prefix (`/agent/`) and, in production, a Cloudflare Access bypass for it. The risk accepted is a public endpoint guarded by a bearer token and rate limits.
- Tables `agent_tokens`, `changes` (renamed from `agent_changes` in ADR 0029), `agent_calls`; migrations `0003_agent_gateway.sql` and `0004_agent_always_allow_permanent.sql`; and an `agent` actor type in the audit log.
- Approval has a second legitimate source (a rule on a token) and a second one-step undo (an admin). ADR 0005 is amended.
- A model that is instructed by page content can still do whatever its token's rules allow. The rules, not the model, are the control: keep rules narrow, keep the default (drafts for approval) for anything legal, and read the audit log.
- A change that touches several pages queues one publish job per page or part. The decision is made once, but the jobs run one after another.
- Unpublishing or deleting a page is not available to an agent. An admin must.

## Update 20 Nov 2026

Spencer reviewed the gateway and made two decisions.

1. **Bearer tokens are the authentication for now. OAuth (phase 4) is deferred.** Nothing in the design blocks it later: sign-in is one function (`authenticateAgent`) that turns a credential into a token row, and rules, limits and audit hang off the token. Revisit when a connector screen that cannot send a header is needed.
2. **Always-allow gets a permanent option** next to the 1 to 7 day ones.
   - **Same confirmation:** the site name typed exactly and the admin's password, every time it is switched on, by an admin only.
   - **Stored as its own flag** (`always_allow_permanent`, migration 0004), not as a far-future date, so it cannot be mistaken for a timed one and cannot silently end.
   - **Revocable:** switching it off (API `DELETE`, or `agent-token.ts always-allow-off`) or revoking the token clears it. Both are audited (`agent.token.always_allow_on` with `permanent: true`, `agent.token.always_allow_off` with `wasPermanent`).
   - **Visible as permanent:** `alwaysAllow: { permanent: true, until: null }` in the token list, `ALWAYS-ALLOW: PERMANENT (no end date)` in the command line list, and `you.always_allow` plus `you.always_allow_meaning` for the AI.
   - **Nothing else widens.** The decision order is unchanged. Deny rules, rate limits, the IP list, the token's own expiry and the kill switch all still win over it. A test covers each.
   - **Cost accepted:** a permanent token can publish any wording or link change that no rule covers, with no one reading it first, until someone turns it off. The mitigations are the floor, the audit log, the owner and admin notification on every publish, one-call undo, and the advice to prefer timed and to keep deny rules on legal pages.

## Amendment, 2 December 2026: a token is its owner, and rules only narrow

Superseded by this amendment: the decision order (floor, always-allow, publish rules, review), the floor, always-allow, approval by rule, the `review` change status, `request_publish`, and "decision outcome goes to review". See [ADR 0005](0005-rollback-and-approval.md) for the model: access is the only rule, and responsibility sits with the user.

- **A token acts as its owner**, through the same core services and the same `can` as the UI and the AI assistant. `publish_change` publishes. Audit: `publish.requested` with `via: "token"`, `agent.change.published`, and the owner and admins are notified.
- **Rules only narrow.** A `deny` rule refuses an action on a page or part when the draft is made. `publish` and `review` rules, and their limits, parse for old data and are dropped on save. Presets are deny rules (`takedown`, `copy-editor`), or none (`drafts`, now "same as its owner").
- **Never-list removed (2 Dec 2026, "no gates for AI").** An agent has exactly its owner's access, narrowed only by deny rules. Donation forms, embeds and bound props are ordinary sections for it. The former never-list is now `good_practice` hints in `get_site` and the MCP instructions. (Superseded by the amendment of 2 Dec 2026, full equality of tools: they now have tools.)
- **Kept:** rate limits (reads, edits, publishes), auto-pause after three blocked attempts in ten minutes, the pause-all kill switch, and one-call undo. (`update_soul` and `propose_plugin` no longer need a person; see below.)
- **Process is a hint.** The server instructions and the descriptions of `publish_change`, `undo_change`, `create_pages`, `remove_link`, `remove_component`, `remove_menu_item`, `edit_text` and `replace_link` say, as "not enforced, just good practice", to show the person a preview and get a yes before a big change, several pages, a delete or a bulk edit. Nothing checks it. `tests/agent-mcp.test.ts` asserts the hints exist.
- **Data:** migration 0008 moves `review` changes to `open` and clears always-allow. The always-allow API, dialog and CLI commands are removed.

## Amendment, 2 December 2026 (third): the gateway offers every management action

The tool table now has two groups: content tools (drafts, changes, publish, undo) and "Manage the site" tools (`ADMIN_OPERATIONS`, level `manage`). A management tool acts directly, not through a change, because settings, users and plugins have no draft. Each one calls the core service with the owner's actor, so `can()` is the only permission check, writes the audit event with `via` and the token, and records the call as `agent.tool` (tool name and reason, never the input).

- **Deny rules.** New actions `manage_*`, `rollback_site`, `read_audit` and `operator` (`shared/agent/rules.ts`, `manageDenial`). Page-scoped rules do not apply to them.
- **Self-lock.** A token cannot change its own access, rules, limits, expiry or address list, and cannot un-pause itself. Stored secrets are write-only everywhere. (It could not create a token either, until the 7 December amendment below.)
- **Removed.** `propose_plugin` (now `install_plugin`), the proposal mode of `update_soul`, and the `actor.agent` and `aiSessionId` guards on non-content services.
- **Context budget.** The tool list is about 66k tokens, so the budget in `shared/agent/context-budget.ts` was raised and others lowered.
- See [ADR 0005](0005-rollback-and-approval.md), amendment three, for the full list of what was added and what stays.

## Amendment, 2 December 2026 (fourth): tool groups on the MCP door

The full tool list (see the generated count in `docs/agent-gateway.md`; about 62k tokens when every group is loaded) is too much to load by default. MCP `tools/list` first showed the `content` group (about 35k tokens with the helpers), with site-management tools in `site_admin`, `design`, `plugins` and `site_ops` (`shared/agent/toolsets.ts`). A client picks groups in the address (`/agent/mcp?tools=all` or `?tools=site_admin,design`). On request, `load_tools` / `call_tool` cover hidden groups. Listing is not a permission. REST is unchanged.

## Amendment, 11 December 2026: cheap role-filtered discovery

Default `tools/list` is now the core set (`get_site`, `list_ops`, `describe_op`, plus `load_tools` / `call_tool`, about 2k tokens). `list_ops` returns the name index filtered by the principal's `can()` rights and unscoped deny rules; `describe_op` returns one full schema. Empty `load_tools` no longer dumps every tool name (use `list_ops`). `?tools=content` still lists the content group. Invoke still re-checks access.

## Amendment, 12 December 2026: tools/list role-filter

`tools/list` (including `?tools=all`) filters with the same `canCallOperation` predicate `list_ops` and `load_tools` already use — one function, not a copy. A publisher no longer sees admin schemas they cannot call. Invoke still re-checks.

## Amendment, 11 December 2026: self-verification ops

`run_checks` and `preview_screenshot` are OPERATIONS (read, `page.read` / draft view rights). Agents pass `change_id` (optional page). Chat calls the same ops through `invoke(chatPrincipal(...))` (`allowChat` + `runChat`); the old chat-only switch arms are gone. Schematic previews remain until the real renderer lands.

## Amendment, 11 December 2026: builder chat as thin adapter

Builder chat no longer has its own `dispatch` / page-op business logic in `ai.ts`. Every chat tool call goes through `invoke(chatPrincipal(actor, sessionId))` after ADR 0012 `checkToolCall` (one task, one bound target). Chat tool names (`add_block`, `update_props`, …) map to registry ops via `CHAT_ALIASES`; the same alternate names are also registered as Operation `aliases` so MCP/REST resolve them to the canonical handler. Handlers share `applyPageOps` with the agent gateway. Chat-only UX (`create_draft`, `request_upload`, `crop_media`, session `publish`) lives in `CHAT_ONLY_OPERATIONS` (`surfaces: ['chat']`). Canonical renames that keep old names as aliases: `publish_page_type` (alias `make_page_type_live`). Embeds use deny action `manage_embeds` (legacy `manage_redirects` still closes them). `get_job` is grouped under `site_admin` with no manage action.

## Amendment, 11 December 2026: GUI page ops as thin adapter

`/api/v1/pages/:id/ops` (GET/POST) and `/undo` call `invoke(guiPrincipal(actor), …)` only. Registry ops `apply_page_ops`, `list_page_ops`, `undo_page_op` (`GUI_ONLY_OPERATIONS`, `surfaces: ['gui']`) wrap the same `applyPageOps` / `listOps` / `undoOp` OT path. No route-level `can()` or Zod beyond the registry input. Client optimistic `applyOps` in `page-editor.ts` stays; the server result is authoritative.

## Amendment, 11 December 2026: GUI settings / users / tokens as thin adapters

Builder `/api/v1/settings`, `/users`, and `/agent` (tokens, pause, webhook) routes call `invoke(guiPrincipal(actor), …)` with `allowGui` / `runGui` / optional `guiInput` on the matching `ADMIN_OPERATIONS`. GUI bodies stay camelCase and omit `reason`; agent MCP/REST keep snake_case + reason. `get_soul` and soul proposals are ordinary `ADMIN_OPERATIONS` (ADR 0005, 12 Dec 2026). Builder-only extras (get/test agent alerts, AI models, per-user tokens, TOTP reset) live in `GUI_ONLY_OPERATIONS` so they do not inflate the MCP tool list. OAuth/device browser flows (Google callback, xAI device login) stay HTTP.

## Amendment, 11 December 2026: GUI brand / page types as thin adapters

Builder `/api/v1/brand` and `/templates` routes call `invoke(guiPrincipal(actor), …)`. Brand/page-type OT saves use `edit_brand` / `update_page_type` with a GUI `replace` doc input; agents keep set/unset. `list_templates` and `list_template_versions` are `GUI_ONLY_OPERATIONS` (builder list shapes). `get_brand` GUI now uses `page.read`, same as the agent tool.

## Amendment, 11 December 2026: GUI plugins as thin adapters

Builder `/api/v1/plugins` (except multipart archive `POST /plugins`) and `/components` call `invoke(guiPrincipal(actor), …)` on matching `ADMIN_OPERATIONS` with camelCase `guiInput`. `list_component_styles` and `plugin_catalog` are `GUI_ONLY_OPERATIONS`. Archive upload stays HTTP.

## Amendment, 11 December 2026: GUI site ops as thin adapters

Builder redirects, embeds, media delete, page bin/unpublish/versions, memory, audit, backups, jobs and system routes call `invoke(guiPrincipal(actor), …)`. `embed_screen`, `archive_embed`, `accept_memory`, `create_backup_key` and `update_backup_settings` are `GUI_ONLY_OPERATIONS`. Binary media upload/view, auth, preview and multipart plugin install stay HTTP.

## Amendment, 11 December 2026: GUI pages / reviews / preview-links as thin adapters

Builder pages list/create/get/publish/submit/checkpoint/version-get, admin agent-changes, reviews and preview-links call `invoke(guiPrincipal(actor), …)`. `list_pages` / `get_page` / `create_page` gain builder-shaped `runGui`. Publish, checkpoint, version get, admin changes and reviews are `GUI_ONLY_OPERATIONS` (builder shapes with no MCP twin). Preview-link ops are ordinary `OPERATIONS` with GUI adapters ([ADR 0030](0030-preview-links-role-parity.md)).

## Amendment, 11 December 2026: GUI site-parts / media / domains as thin adapters

Builder site-parts, domains, sites, media (except binary view/files streaming), and multipart plugin archive install call `invoke(guiPrincipal(actor), …)`. Multipart routes parse the form then pass buffers into `upload_media` / `install_plugin_archive`. `add_site_part` / `list_media` / `upload_media` gain builder `runGui`. Site-part OT/publish, sites, media get/patch, and archive install are `GUI_ONLY` or GUI-shaped as needed. `list_domains` and `change_domain` are ordinary `ADMIN_OPERATIONS` (ADR 0005, 12 Dec 2026). Crop and alt suggestions are ordinary `OPERATIONS` (ADR 0005, 12 Dec 2026).

## Amendment, 11 December 2026: GUI releases / briefs + HTTP allowlist

Releases and page briefs call `invoke(guiPrincipal(actor), …)`. `agent_presets` and `list_agent_audit` are `ADMIN_OPERATIONS` reads (`settings.manage` / `can()`, ADR 0005, 12 Dec 2026). `list_notifications` is an ordinary `OPERATIONS` read: the signed-in person's own rows, no role gate. Page briefs are ordinary `OPERATIONS` too (`page.edit` / `can()`): a token's `build_page_brief` composes `create_page` and, when a type is saved, `define_page_type`, so those undo classes apply (ADR 0029). AI session SSE and status stay HTTP: content tools already run through `invoke(chatPrincipal)` inside `runAiTurn`. Permanent HTTP paths are listed in `server/api/v1/ALLOWLIST.md` and enforced by `tests/api-v1-thin-adapters.test.ts` (no domain imports / `can()` outside the allowlist).

## Amendment, 11 December 2026: naming aliases + subtract legacy

Operation `aliases` resolve chat/legacy names to the canonical handler (`publish_page_type` keeps `make_page_type_live`). Embeds use `manage_embeds`; `get_job` is `site_admin` without a backups deny action. The production `callOperation` wrapper is gone: MCP, agent REST, GUI and chat all call `invoke` (tests keep a thin helper). Dead `findActiveAiSession` removed. Builder `/api/v1` routes outside the HTTP allowlist stay invoke-only; `applyPageOps` stays in the pages engine and agent handlers, not in routes.

## Amendment, 7 December 2026: tokens mint tokens

Spencer, 7 Dec 2026: "Fine for the token to appear in the AI's chat", and "if the ai already has an operator token that it uses, it has god mode, why should we prevent it from seeing another token".

- **A token acts with its owner's full rights, minting included.** An admin or operator token (draft access) can call `create_token` (`POST /agent/v1/manage/tokens/create`) and `rotate_token` (`POST /agent/v1/manage/tokens/rotate`) and gets `{ token, secret }` back once. Publisher and editor tokens cannot, as before for the people themselves in Settings, Users.
- **Never above the caller.** The new token's owner must have a role the caller can manage (at most the caller's; only an operator for an operator), a read-only token makes only read-only tokens, the caller's deny rules and address list carry over, and it expires no later than the caller. A token with deny rules rotates only itself. The same owner check now applies to people too: an admin cannot make or rotate an operator's token.
- **Expiry.** Minted tokens expire after 90 days by default (`expires_in_days`; leave it out for 90 days, `null` means it does not expire). The GUI, REST and MCP all use that one rule. Expired tokens are refused at sign-in with the same 401 as a revoked token, and an expired token cannot be rotated.
- **Headless accounts.** `invite_user` with `active: true` creates an account that is active at once, with no password and no invite email, so it can own a token straight away. The person can set a password later with Forgot password. Chosen over a separate machine-user type because it reuses the one user model and returns no extra secret.
- **Audit.** `user.created`, `agent.token.created` (owner, access, expiry), `agent.token.regenerated` and `agent.token.revoked`, each with the acting token in `details.agent`, plus `agent.tool` with the reason. Secrets are never logged.
- **Cost accepted.** Minted secrets sit in the chat history and the AI provider's logs. Operators should run such agents on a provider or plan that does not train on chats and keeps minimal or zero data, use expiries, and rotate or revoke when in doubt.
- **Context budget.** The two tools took 2k tokens from headroom (`toolList` 68k to 70k).

## Amendment, 13 December 2026: no `?tools=all`

`/agent/mcp?tools=all` is refused. No client in [how-to/connect-mcp.md](../how-to/connect-mcp.md) (Claude Code, Cursor, ChatGPT, claude.ai, Grok) puts a `tools` query on the address, and neither do the e2e tests or the docs site. Clients that can only call tools returned by `tools/list` call `call_tool`, which is in the default list and runs any gateway tool by name. Invoke still re-checks access. The server sets `tools.listChanged` to false, so `load_tools` returns schemas in the tool result and does not register tools. `FULL_TOOL_LIST_TOKENS` is removed. A named `?tools=` list remains the way to register one group's schemas at connect time. Nothing we document uses it.

## Amendment, 13 December 2026: load_tools takes names

`load_tools` takes `names` (1 to 8), not `groups`. The content group was 151,066 characters, about 50k tokens, and a typical edit does not need every page, menu and media schema. `tools.listChanged` stays false: Claude, Cursor, ChatGPT, claude.ai and Codex only call tools from the initial `tools/list`, and a mid-session list change is not something this server sends or that those clients reliably apply. `call_tool` is already in that list, so registration is not required to run a tool. `describe_op` remains the one-schema read. The cap of 8 is one task (a takedown or a new page). The working-set line is the 8 largest schemas plus a margin (18,000 tokens). The 42,000 tokens freed from the old 60,000 line move to headroom. A named `?tools=` group is still the connect-time registration path and stays outside the 128k.

## Amendment, 13 December 2026: no named `?tools=` groups

This supersedes the sentences above that left a named `?tools=` list as connect-time registration.

No client config uses one. Checked: [how-to/connect-mcp.md](../how-to/connect-mcp.md) (Claude Code, Cursor, ChatGPT, claude.ai, Grok), [tutorials/first-page-with-mcp.md](../tutorials/first-page-with-mcp.md), the client examples in [agent-gateway.md](../agent-gateway.md), and [docs-site/guide/connect-ai.md](../../docs-site/guide/connect-ai.md). Each address is `/agent/mcp` with no query. The groups `content`, `site_admin`, `design`, `plugins` and `site_ops` stay as labels on `list_ops` (`group`) and the tool reference. They are not a connection option. Any `?tools=` value, including `all`, a former group name, and an unknown name, is `400 validation_failed`. The message is the old `?tools=all` refusal, widened: omit the query, then `list_ops`, `describe_op`, and `call_tool`. An empty query is the core `tools/list`. Before this, an unknown name was ignored and the connection still listed the content group.

## Amendment, 16 December 2026: Cloudflare Access is optional

"The builder host sits behind it" above assumes Access. Access is optional. The `/agent/` paths are guarded by the bearer token, the token's rules, the rate limits and the audit log whether or not Access is in front, and they stay the permanent token door ([ADR 0042](0042-one-core-and-ai-parity.md), amendment 16 December 2026). The Bypass steps apply only when the operator uses Access.

## Update 17 December 2026: the rate-limit wait is the time left in the window

`retryAfterSeconds` used to be a fixed pause: 30 seconds for reads and edits, 600 for the hourly publish limit, 3600 for the daily one. It is now the oldest counted call still inside the window, plus the window, minus now, rounded up to a whole second, and at least 1. The error message names that same number. Reads and edits use a minute. Publish refusals for an hour or a day are superseded by [ADR 0054](0054-publish-queue-and-volume-alerts.md); the remaining publish 429 is the server ceiling, and that reply uses the same wait.

## Amendment, 17 December 2026: photograph the existing page, do not build another renderer

The 11 December line "schematic previews remain until the real renderer lands" is out of date. The publish renderer has drawn the editor canvas and preview links since 21 November 2026 (`renderPageHtml` in `server/services/render.ts`). `preview_screenshot` photographs that HTML with Playwright and returns a WebP. With `change_id` the picture includes that change's draft header, footer, menus and its other pages. A change that only drafts the header or footer photographs `/` (or a path you pass) with those drafts. It does not draw a second page. The editor canvas scopes its extra sheets with `:where(.sb-canvas)` and inserts them before the page stylesheet, so section CSS still wins ([11-theming.md](../11-theming.md)).

Update, 17 December 2026: that photograph is taken on a private origin. The camera fulfills this site's media (every size and format the renderer emits, including an uploaded WOFF2) and the builder's preview scripts from the same lookup as the preview media route, and aborts every other request. Root-relative addresses do not resolve on about:blank, and the headless browser has no session, so those files were missing. A missing browser is `invalid_state` ("The draft could not be photographed…"). A page draft uses the draft brand, and any draft header, footer, banner or menu, when those differ from the published ones. The photograph's note says which. A brand task photographs the home page, or the first page when there is no home page, drawn with the unpublished brand. Images are set to load before the picture is taken, and that wait is bounded. The camera keeps the opening viewport so heroes sized in vh match a visitor's screen, waits until each photo has finished loading, then decodes it, because a `decoding="async"` photo can be loaded and still paint blank in a full-page shot. It then scrolls through the page and returns to the top before the picture is taken.

## Amendment, 19 December 2026: connector OAuth is built

The 20 November decision that OAuth was deferred is superseded for MCP connectors. OAuth is built. Skewstone is the authorization server. A connection is an `agent_tokens` row with `kind: oauth`, owned by the person who allowed it. `authenticateAgent` still turns a credential into that row: `sbt_` is unchanged, and `sbo_` is an access token for one MCP address. Rules, limits, pause and audit hang off the row as they do for a bearer token. The public steps are [Connect an AI by MCP](https://docs.skewstone.com/guide/connect-ai.html) (`docs-site/guide/connect-ai.md`). Bearer tokens stay for clients that can send a header. Company single sign-on is not this amendment.
