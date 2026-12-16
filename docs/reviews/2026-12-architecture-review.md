# Architecture review: one core layer with thin clients

- **Date:** 15 December 2026
- **For:** Spencer
- **Scope:** every write path from a client to storage, business logic outside the core, parity between clients, consistency, and where ADRs 0035 to 0038 land. This review changes no code.
- **Base:** measured on `main` at `38f767a`, then re-run on `61e1113` after [ADR 0035](../decisions/0035-one-policy-path-and-one-account-per-person.md), [0036](../decisions/0036-agent-token-lifecycle.md), [0037](../decisions/0037-mail-per-site.md) and [0038](../decisions/0038-audit-log.md) merged (#284, #283) and [#286](https://github.com/unkn0wn1/skewstone/pull/286) merged. Every result was the same, except that #286 fixed the token expiry difference noted in F4. Line numbers are for `61e1113`.
- **Clients:** the request named "GUI, rust and MCP". The repository has no Rust: no `*.rs` file and no `Cargo.toml` (Appendix A1). Spencer confirmed he meant REST. The three clients are the builder GUI (`/api/v1`, session cookie), the agent REST API (`/agent/v1`, bearer token) and MCP (`/agent/mcp`, bearer token). Builder chat and the CLI scripts are reported as two more clients.
- **Method:** every count comes from a command in [Appendix A](#appendix-a-commands). Every behaviour claim was checked with a throwaway test against the real services, listed in [Appendix B](#appendix-b-probes). Those tests are not committed.
- **Proposal:** [ADR 0039](../decisions/0039-core-operations-layer.md), status Proposed.

## Summary

1. **A publisher's or an editor's agent token can change roles and status on its site, including making its own owner an admin.** It works over MCP and REST. The GUI refuses the same call. `update_user` checks `users.manage` only in its GUI handler. Fix this first (PR 1, open as [#288](https://github.com/unkn0wn1/skewstone/pull/288)).
2. **`invoke()` authorises nothing.** The docs say `can()` runs inside it. Its three branches (GUI, chat, token) only parse and dispatch. Rights are checked 263 times in seven places, by 33 helper functions under 24 names, and a second, hand-kept table decides what `list_ops` shows.
3. **The core table carries each client's code.** 143 of 170 operations have two or three handlers (`run`, `runGui`, `runChat`). 123 have more than one input schema. The thin-adapter test checks route files only, so per-client logic moved from `server/api` into `server/services/agent/gui-*.ts` instead of going away.
4. **One operation follows different rules on different doors.** Hiding the alert address, alt text at upload, deleting a live page, searching media from chat and a chat-only page-type write all differ by client. Each difference is a rule written in a handler or in the browser. #286 fixed one more (token expiry) by moving the rule into one core function, which is the pattern this review recommends.
5. **Undo and audit are not atomic and not uniform.** The undo snapshot is written outside the write's transaction, and only when the call goes through `invoke()`, so kit apply and the CLI skip it. The audit log has 129 writers, 4 raw inserts and three names for the channel.
6. **The tests would not catch this class of bug.** Cross-door parity tests name 13 of 101 writes. A generated role matrix over all 163 MCP and REST tools found the `update_user` hole in about 70 seconds.
7. **The foundations are good.** One error envelope. Real SQLite in every test, and no `vi.mock`. No `@ts-ignore`. Four `any` in all of `server/`. One validation path for content (`applyPageOps`). HTTP routes that are already thin (168 files, 1,660 lines).

The target ([ADR 0039](../decisions/0039-core-operations-layer.md)): an operation is one definition, with one input schema, one declared right, one `execute`, one undo kind, one audit record and one result. `invoke()` is the only pipeline, and it calls ADR 0035's `authorise()` for every principal. Clients authenticate, decode, call and render. Tests fail when that stops being true. Spencer decided this shape on 15 December 2026: `invoke()` is the one way in, one REST API generated from the registry serves the GUI, the CLI and any app with the same bodies, there is no separate agents API, and MCP tools come from the same registry and call `invoke()` in process.

## How a call travels today

| Client | Entry | Principal | Handler the registry runs | Input schema |
| --- | --- | --- | --- | --- |
| GUI | `server/api/v1/**` (135 of 168 route files call `invoke`) | `guiPrincipal(actor)`, from the session (`server/middleware/api-auth.ts`) | `runGui` (129 ops) | `guiInput` when set (122 ops), else `input` |
| REST | `server/routes/agent/v1/[...slug].ts`, then `runRest` (`server/utils/agent.ts:104-116`) | `agentPrincipal(agent, 'rest')` | `run` | `input` |
| MCP | `server/routes/agent/mcp.ts`, then `toolResult` (`server/services/agent/mcp.ts:134-157`) | `agentPrincipal(agent, 'mcp')` | `run` | `input` |
| Chat | `ai/sessions/[id]/messages.post.ts`, then `runTool` (`server/services/ai.ts:128-162`) | `chatPrincipal(actor, sessionId)` | `runChat` (18 ops) | `chatInput` when set (3 ops), else `input` |
| CLI | `scripts/**/*.ts` | an actor object the script builds | none: 21 of 29 script files import services, none call `invoke` | none |

`invoke()` is `server/services/agent/operations.ts:2222-2280`. The GUI branch (2226-2235) and the chat branch (2236-2244) parse and run the handler. The token branch (2246-2279) adds the read-only check, rate limits and `manage_*` deny rules. No branch calls `can()`. The only `can()` calls in the file are at line 299 (`describe_op`), 1864 (chat `get_brand`) and 2085 and 2088 (snapshot undo).

## Findings, worst first

### F1. A token can raise its owner's role (critical)

**What.** A publisher's token calls `update_user` and sets the publisher's own role to admin. An editor's token demotes an admin or deactivates one. The GUI returns `forbidden` for the same call.

**Evidence.**

- Probe B1 output: `mcp publisher self -> admin: ok | stored role after: admin`, `rest … ok … admin`, `gui … forbidden … publisher`. An editor's token demotes another admin (`ok`) and deactivates one (`ok`).
- The only `users.manage` check is in the GUI handler: `server/services/agent/gui-admin.ts:190-198`.
- The token handler calls the service directly: `server/services/agent/admin-operations.ts:675`.
- The service checks the operator flag, self-demotion and the last operator, but never `users.manage`: `server/services/users.ts:88-130`. Its self-demotion guard (line 96) does not stop a non-admin raising themselves, because `patch.role !== 'admin'` is false for that call.
- Neither door checks before `invoke()`: `server/services/agent/mcp.ts:145`, `server/utils/agent.ts:115`.
- No test covers it. `tests/agent-manage.test.ts:132-136` checks four tools for an editor, not `update_user`. `tests/agent-gui-admin-parity.test.ts` checks `get_settings`, `list_users`, `list_tokens`, `update_settings` and `invite_user`.
- It contradicts the red-team record: row RT3 of `docs/agent-gateway-red-team.md` says a token cannot raise its own access.

**Exposure.** The gateway must be on (`SITEBUILDER_AGENT_GATEWAY=1`) and the caller needs a valid publisher or editor token. On the public demo the agent door is tailnet only and user changes are locked (ADR 0023, ADR 0020 addendum).

**Fix.** PR 1 adds the check to the service now. PR 4 removes the cause: `invoke()` authorises every call.

### F2. `invoke()` authorises nothing; rights are checked in seven places (high)

**What.** Each handler, or the service behind it, must remember its own check. Discovery uses a separate copy of the rules.

**Evidence.** Authorisation calls outside `invoke()` (Appendix A3):

| Where | Calls | Files |
| --- | ---: | ---: |
| Domain services (`server/services/**`, including `agent/tokens.ts`, `agent/changes.ts`, `agent/admin.ts`, `agent/user-tokens.ts`, `agent/webhook.ts`) | 136 | 37 |
| Registry handler modules (`agent/gui-*.ts`, `admin-operations.ts`, `operations.ts`, `gateway.ts`, `media.ts`, `self-verify.ts`) | 77 | 13 |
| The browser (`app/`) | 36 | 19 |
| Allowlisted HTTP routes (preview and media streaming) | 7 | 7 |
| Listing filters (`discovery.ts`, `mcp.ts`) | 5 | 2 |
| `server/utils/api.ts` (`requireCan`) | 1 | 1 |
| `shared/` | 1 | 1 |
| `invoke()` | 0 | 0 |

- 33 wrapper functions under 24 names (Appendix A4). `need()` alone is defined 8 times: once in `admin-operations.ts` and once in each of seven `gui-*.ts` modules.
- 14 operations have the same rule written twice, once in the GUI handler and once in the token handler, with none in the service. Examples: `get_settings` (`gui-admin.ts:141`, `admin-operations.ts:258`), `get_soul` (149, 549), `test_ai_connection` (173, 614), `get_brand` (`gui-brand.ts:59`, `admin-operations.ts:771`), `list_releases` (`gui-misc.ts:59`, `admin-operations.ts:1080`), `get_system_status` (`gui-site-ops.ts:152`, `admin-operations.ts:1120`), and the page bin (`gui-content.ts:138`, `gateway.ts:330`) and media bin (`gui-infra.ts:144`, `agent/media.ts:84`) reads. `update_user` is the operation where one copy was never written.
- What `list_ops`, `tools/list`, `load_tools`, the chat tool list and snapshot-undo re-authorisation use is `operationRight()` with a 40-entry `RIGHT_OVERRIDE` (`server/services/agent/discovery.ts:32-104`). Its own comment says it "matches need()/core services", which means it is a hand copy. `invoke()` never reads it.
- Four docs and three comments say the opposite: `docs/02-architecture.md:20` and `:56`, `docs/14-api.md:11`, `docs/positioning.md:52`, `server/services/agent/principal.ts:2`, `server/services/agent/discovery.ts:2`, `server/services/agent/operations.ts:2083`.

**Why it matters.** A forgotten check is a privilege escalation, and only a test that tries every operation as every role would notice.

**Fix.** PR 4.

### F3. The core table holds each client's handlers and schemas (high)

**What.** The single registry is single in name. Most operations carry a handler and a schema per client.

**Evidence** (Appendix A2, probe B4):

- Handlers: 27 operations have only `run`. 125 have `run` and `runGui`, 14 have `run` and `runChat`, and 4 have all three. In all 129 operations with a `runGui`, it is a different function from `run`.
- Three handler signatures: `(ctx, SignedInAgent, input)` for tokens and `(ctx, Principal, input)` for the GUI and chat.
- 123 operations have more than one input schema (122 `guiInput`, 3 `chatInput`). The same field is `is_operator` on MCP and `isOperator` in the GUI (`gui-admin.ts:117-123`). `current_hash` is `currentHash`. Token expiry is `expires_in_days` on MCP, and `expiresAt` or `expiresInDays` in the GUI.
- The table changes after it is built: 103 `gui(…)` calls and 3 `enableChatOnAdmin(…)` calls attach handlers by name (`operations.ts:1861-1981`). One operation's definition can sit in four places: `operations.ts` or `admin-operations.ts`, a `gui-*.ts` module, the wiring block, and `chat-ops.ts`.
- 34 token handlers call functions in the GUI modules. For example, `restore_page_from_bin` runs `GuiContent.restorePageFromBin` (`admin-operations.ts:1032`). 30 of them pass `agentPrincipal(agent, 'rest')`, so a call that came over MCP is recorded as REST. The "GUI adapters" are shared core code under the wrong name.
- Handlers are stored with `input: never` and return `unknown`, so the wiring needs 105 casts (`as Operation['runGui']` and the like) and the tests use `as any` 109 times in 49 files.
- `tests/api-v1-thin-adapters.test.ts:40-66` scans `server/api/v1` route files for service imports and `can(`. It does not scan `server/services/agent/gui-*.ts`, `chat-ops.ts`, `admin-operations.ts`, `server/routes`, `server/middleware` or `app/`. It kept the routes thin. The logic moved one folder down.

**Fix.** PR 8 merges the two HTTP routers into one REST API. PRs 9 to 17 give each operation one handler and one schema, area by area, and delete that area's GUI routes and handlers. PR 5 keeps it that way.

### F4. One operation follows different rules per door (high)

| Operation | One door | Another door | Evidence |
| --- | --- | --- | --- |
| `update_user` | GUI: needs `users.manage` | Tokens: no right check | F1 |
| `create_token` | At `38f767a`, GUI: a blank expiry meant never | At `38f767a`, tokens: 90 days | Fixed by [#286](https://github.com/unkn0wn1/skewstone/pull/286): every path now calls one function, `decideTokenExpiry` (`agent/token-expiry.ts`). The two input schemas remain (`expires_in_days` on MCP; `expiresAt` or `expiresInDays` in the GUI, `agent/tokens.ts:56-58`) |
| Alert address | GUI: the full address from `get_settings` and `get_agent_alerts` | Tokens: `get_settings` hides the path (`safeSettings`, `admin-operations.ts:257-261`), but `get_agent_alerts` returns it in full, because it runs the GUI handler (`admin-operations.ts:1264`, `agent/webhook.ts:57-61`) | probe B3. ADR 0005 says agents see the host only |
| `upload_media` | GUI: alt text not required | Tokens: alt text required for photos (`agent/media.ts:193`), plus an extra audit row, `agent.media.uploaded` (204) | |
| `set_alt_text` | GUI: the rule at `gui-infra.ts:163`; returns the raw database row | Tokens: the same rule copied at `agent/media.ts:165`; an extra audit row with the old value (169); returns `mediaView` and a note | |
| `delete_page` | Browser: hides Delete on a live page ("Take it offline first", `app/utils/page-actions.ts:36-37`) and shows it on other people's drafts | Server, both doors: deletes a live page in one call (`binPage(…, { takeOffline: true })`, `gui-site-ops.ts:110`, `admin-operations.ts:1021`) and refuses other people's drafts without `page.restoreFromBin` (`pages.ts:390-391`) | the browser and the server disagree both ways |
| `list_media` | Chat: its own query, alt text only, 20 rows (`chat-ops.ts:182-188`) | GUI and tokens: the `listMedia` service | three handlers, two queries (`operations.ts:1107-1108`, `gui-infra.ts:143-153`) |
| `create_draft` | Chat only: changes a page's type with a raw update, with no draft op and no audit row (`chat-ops.ts:236`) | No other door has this write | |
| `rollback_site` | GUI: the reason is checked in the route (`releases/[id]/rollback.post.ts:6`) and again in `GuiMiscI` | Tokens: the reason is checked in the op input | three schemas for one field |

**Fix.** The area PRs (9 to 17) move each rule into the one schema or the domain service. Spencer decides the upload rule (open question 1 in ADR 0039).

### F5. Undo and audit are not atomic, not uniform, and can be skipped (medium-high)

- `runWithSnapshotUndo` (`agent/snapshot-changes.ts:96-125`) captures, runs and records with no transaction. If recording fails, the write stays live with no undo row. For an async operation, another write can land between the capture and the write. At least 8 of the 101 writes are async (probe B6).
- Undo is recorded only inside `invoke()`. Code that calls services directly writes snapshot-kind data with no undo row: `server/services/kits/apply.ts` (`publishSitePart` 76, `updateSettings` 125, `createEmbed` 137, `saveComponentSettings` 180, `publishPage` 201, `editBrand` 282, `publishBrand` 292). `scripts/publish-kit.ts:54` applies a kit to an existing site that way. ADR 0029 promises that every publish can be undone.
- 129 `audit()` calls in 44 files, and 4 raw inserts into `install.db` `audit_events` (`multisite/sites.ts:128`, `multisite/site-templates.ts:85`, `multisite/import.ts:263`, `sign-in.ts:53`).
- Three names for the channel: `Via` in `context.ts:31` (human, ai, token), `PrincipalVia` in `agent/principal.ts:10` (gui, chat, mcp, rest), and the audit `actorType` in `audit.ts:18` (system, agent, ai, user). ADR 0038 adds a fourth (gui, ai, token, oauth, system). Provenance rides on `ActingAs` (`agent` and `aiSessionId`, 27 reads in 11 files).
- Some audit rows exist on one door only: `agent.media.uploaded`, `agent.media.alt_set` and `agent.tool` (`operations.ts:2201-2210`).

**Fix.** PR 6 (call context), PR 7 (one transaction), then ADR 0038. PR 19 puts kit apply through `invoke()`, and PR 20 makes the CLI a REST client.

### F6. Tests do not cover parity between doors (medium-high)

- The nine parity test files name 28 of 170 operations and 13 of 101 writes (Appendix A8).
- 104 unit test files import services without going through `invoke()`, so they skip the handlers where F1 sits. 91 files go through `invoke()`.
- Probe B2 ran all 163 MCP and REST tools as a publisher's and an editor's token in about 70 seconds. `list_ops` hides 83 tools from a publisher. Of those, 75 were refused, 6 returned `not_found` because they look up their target before checking the right, `disconnect_xai_login` checked its feature flag first, and `update_user` succeeded. For an editor, 49 are hidden: 47 refused, `disconnect_xai_login` again, and `update_user` succeeded.
- The good part: no `vi.mock` anywhere, `vi.fn` in 1 file, `vi.spyOn` in 5, 257 unit test files on real SQLite, 27 HTTP API test files, 58 Playwright specs, and 54 guard tests that read source.

**Fix.** PR 3 turns probe B2 into a test.

### F7. The browser decides access and rules (medium)

- `app/` makes 36 authorisation calls in 19 files, reads `isOperator` 19 times in 10 files, and imports `#shared/roles` in 22 files.
- `app/utils/page-actions.ts` has rules the server does not have and misses the one it does have (F4).
- Things the agent can do and the GUI cannot: there is no Memory screen, but chat tells people to delete a memory "in Settings, Memory" (`chat-ops.ts:203`); no notifications bell (the route exists and the app never calls it); no forgot-password page (both routes exist and the app never calls them); no version list for the brand, page types or site parts (the routes are unused).
- Only one of the five assistant task types has a GUI caller (`page_edit`, `app/composables/useAssistant.ts:69`). The page-type and brand tasks name five tools that are not operations: `get_template`, `set_template_rules`, `set_brand_tokens`, `list_themes` and `run_contrast_checks` (`shared/ai-tasks.ts:33-34`). ADR 0012 promises an assistant panel on Page types and on Brand.

**Fix.** PR 18 (capabilities and affordances, as ADR 0035 asks). The missing screens and task types need a decision (open questions 3 and 4 in ADR 0039).

### F8. Twin operations and drifting names (medium)

- Six read operations have a twin, and both twins are on every door: `list_agent_changes` and `list_changes`, `get_agent_change` and `get_change`, `preview_agent_change` and `preview_change`, `list_templates` and `list_page_types`, `embed_screen` and `list_embeds`, `get_site_part_doc` and `get_site_part`. Each pair is two implementations with two shapes, and both twins count against the agent's context.
- One idea, several names. A page type is `*_page_type` in MCP and the `templates` table, service, routes, app pages and `list_templates`. A section in the UI is a component in MCP and a block in chat, in the page document (`blocks`) and in `set_block_css`. Publish history in the UI is `reviews` in the table and operations and `approvals` in the app's routes. "Agent change" survives in GUI operation names although ADR 0029 says every change is a user change.
- One name, different functions: `actorOf` three times (`shared/roles.ts:99`, `agent/principal.ts:40`, `admin-operations.ts:240`), `requireAgentToken` twice (`agent/tokens.ts:290`, `agent/principal.ts:48`) and `Principal` twice (`shared/roles.ts:104`, `agent/principal.ts:18`).

**Fix.** In the area PRs, with an alias for one release when a tool name goes away.

### F9. Dead code (medium-low)

- 16 exported functions are referenced nowhere, and 28 only by tests (Appendix A9). `canOnSite`, which ADR 0031 names as the check on every call, is used only by tests. Production uses `principalOnSite()` and then `can()`.
- Review-era code: nothing has created a pending review or an `in_review` state since 2 December. The only insert is `queuePublish`, with state `approved` (`reviews.ts:157-176`). Five edit paths still branch on `in_review` (`site-parts.ts:141`, `pages.ts:284` and `:365`, `brand.ts:99`, `templates.ts:170`) through three copies of `withdrawPending` and one `withdrawPendingReview`.
- Four `/submit` routes only alias publish. No app code calls them. Two API tests do (`tests/api/admin.test.ts:197`, `:218`), and `docs/14-api.md:87` lists them.
- `CORE_MCP_TOOLS` is a deprecated alias (`discovery.ts:10-11`). `CHAT_ALIASES` (`chat-ops.ts:28-49`) repeats the aliases the operations already declare.
- Two GUI handlers, for `discard_change` and `undo_change`, are wired but no route calls them.

**Fix.** PR 2.

### F10. Smaller gaps (low)

- **Validation twice.** 19 routes outside the allowlist declare their own Zod schema before `invoke()` (Appendix A10). `docs/14-api.md:10` says routes do not.
- **Writes in middleware.** `server/middleware/api-auth.ts:55` writes the person's row in the site file during authenticated requests (`ensurePerson`), and every access write copies the site's people into `install.db` again (`people-access.ts:35`). ADR 0035 step 3 removes both.
- **A route that composes two writes.** `server/api/v1/media/[id]/index.patch.ts` calls `set_alt_text` and then `set_media_focal_point`, with no transaction around the pair.
- **No idempotency.** No write accepts an idempotency key. A retried MCP call can create two pages, mint two tokens or send two invites.
- **Untyped request context.** `event.context` carries six keys (`actor`, `site`, `siteRoute`, `siteMissing`, `identity`, `accessEmail`) with no `H3EventContext` declaration, so reads cast (`server/utils/api.ts:49`, `server/middleware/api-auth.ts:28`).
- **Error catalog.** `ERROR_CATALOG` has no entry for `ai_unavailable` or `not_set_up`, both of which an agent can receive (`agent/error-catalog.ts:25-38`, `errors.ts:4-19`).
- **Sign-in policy in a route.** The rate limits and the demo lockout live in `server/api/v1/auth/login.post.ts:19-42`. An external sign-in (the ADR 0035 notes) would need a copy.
- **Four draft engines.** Pages, the brand, site parts and page types each implement conflict checks, draft ops and sealing (Appendix A11). This is duplication inside the core, not client logic, and is left out of this plan.

### What holds up

- One error envelope, `{ error: { code, message, fields? } }`, on every door. The agent doors add `recovery` and `next` (`agent/error-catalog.ts:41-48`).
- One validation path for content: block schemas run in `applyPageOps` (`pages.ts:226`) for the GUI, chat and tokens.
- Type discipline: 4 `any` in `server/`, 1 in `shared/`, none in `app/`. No `@ts-ignore`.
- Tests use real SQLite and real HTTP, not mocks.
- The HTTP routes are thin, and the registry generates `tools/list`, the OpenAPI file and the tool reference.

## 1. Layers today: every write area

GUI routes are under `/api/v1`. REST paths are under `/agent/v1`, and the MCP tool has the same name as the operation. "Service" is the domain function both doors end up in.

| Area | Operation | GUI entry | REST and MCP entry | Validation | Authorisation | Undo and audit | Same function on every door? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Page | `create_page` | `POST /pages`, then `GuiContent.createPage` (`gui-content.ts:154`) | `/edits/create-page`, then `G.createPageFor` | route schema (`pages/index.post.ts:5`), `guiInput`, `input`; page-type rules in the service | service `createPage` (`pages.ts:131`); token deny rules in the change handle | draft (a content change on both doors); service audit | Yes, `createPage`, through two wrappers |
| Page | `delete_page` | `DELETE /pages/:id`, then `GuiSite.deletePage` | `/manage/pages/delete` | two schemas | service `binPage` (`pages.ts:389-391`); the browser decides differently (F4) | snapshot; service audit | Yes, `binPage(…, { takeOffline: true })` |
| Block | section edits | `POST /pages/:id/ops`, `apply_page_ops` (GUI only, ADR 0033) | `add_component`, `edit_component`, `move_component`, `remove_component`; chat `add_block` and the rest | block schemas in `applyPageOps`, plus three input schemas | `applyPageOps` (`pages.ts:226`); scoped token deny rules (`agent/changes.ts`) | draft. GUI edits group by OT op (`undo_page_op`); token edits group into a change | Yes, `applyPageOps` |
| Section | `set_block_css`, `set_component_style` | the OT op `set_block_css`; `PUT /components` | `/edits/block-css`; `/manage/components/style` | CSS sanitiser in the service; two schemas | `applyPageOps`; `saveComponentSettings` (`components.ts:90`) | draft; snapshot | Yes |
| Media | `upload_media` | multipart `POST /media` (allowlisted), then `GuiInfra.uploadMedia` (`gui-infra.ts:158`) | `/media/uploads`, then `M.uploadMediaFor` (`agent/media.ts:176`) | buffer for the GUI; base64, 20 MB a call and alt text required for tokens | `need()` in the GUI handler and again in `uploadMedia` (`media.ts:217`) | snapshot; service audit plus a token-only row | Service yes; rules differ (F4) |
| Media | `set_alt_text` | `PATCH /media/:id` (two operations, F10) | `/media/{media_id}/alt` | the same rule copied twice (F4) | `updateMedia` (`media.ts:548`) | snapshot; a token-only audit row | Service yes; result shapes differ |
| Media | `delete_media` | `DELETE /media/:id` | `/manage/media/delete` | two schemas | service `binMedia` (`media.ts:605`) | snapshot | Yes |
| Brand | `edit_brand` | `POST /brand/ops`: a whole document and a base revision | `/manage/brand/edit`: `set` and `unset` | two input models; `validateBrandDoc` in the service | service `requireActorCanEdit` (`brand.ts:16`); a second copy in the token handler (`admin-operations.ts:781`) | draft | Yes, `editBrand`, with two input models |
| Brand | `publish_brand` | `POST /brand/publish` and `/brand/submit` | `/manage/brand/publish` | two schemas | service `require` (`publish-now.ts:76-77`); a second copy plus the publish rate limit on tokens | snapshot | Yes |
| Nav | site parts | `POST /site-parts/:id/ops`, `edit_site_part` (whole document) | `add_menu_item`, `rename_menu_item`, `remove_menu_item`, `set_menu_item_tile`, `set_header`, `set_footer`, `set_banner`. Tokens can also call `edit_site_part` (`operations.ts:519`) | per-tool schemas; site-part schema in the service | service `editSitePart` (`site-parts.ts:111`); token deny rules | draft; publish is a snapshot. `edit_site_part` from a token writes a draft with no change row | Yes, `editSitePart`, with two undo groupings |
| Page type | `update_page_type` | `POST /templates/:id/ops` (whole document) | `/manage/page-types/update` (merge) | two input models | service `editTemplate` (`templates.ts:145`); a second copy in the token handler (`admin-operations.ts:829`) | draft; publish is a snapshot | Yes |
| Publish | `publish_page` | `POST /pages/:id/publish` and `/submit`, with a route schema | `/pages/{page_id}/publish` (the GUI function, `operations.ts:1469`); `publish_change`; chat `publish` (`chat-ops.ts:206`) | route schema and op schemas | service `require` (`publish-now.ts:33`) | snapshot (`publish_page`); draft (`publish_change`) | Yes, `publishPage`, through four entries |
| Publish | `rollback_site` | `POST /releases/:id/rollback` | `/manage/releases/rollback` | route schema, `GuiMiscI`, op `input` | service `rollbackSite` (`publish.ts:344`) | exempt | Yes |
| User, role | `update_user` | `PATCH /users/:id`, then `GuiAdmin.updateUser` with `need(users.manage)` (`gui-admin.ts:190-198`) | `/manage/users/update`, straight to `updateUser` (`admin-operations.ts:675`) | camelCase in the GUI, snake_case for tokens | **GUI handler only**; the operator-flag rules sit in the service (`users.ts:88-130`) | exempt; service audit | Same function, but only the GUI door is checked (F1) |
| Invite | `invite_user` | `POST /users` | `/manage/users/invite` | two schemas | service `inviteAndNotify` (`site-admin.ts:70-71`) | exempt; service audit | Yes, but site #1 uses `inviteUser` (`users.ts:55`) and other sites use `inviteToSite` (`multisite/invites.ts:28`): two implementations |
| Token | `create_token` | `POST /agent/tokens` or `POST /users/:id/tokens` (`GuiI.createToken` takes either body, `gui-admin.ts:129`) | `/manage/tokens/create` | three body shapes; one expiry rule since #286 (`decideTokenExpiry`) | service: `requireManager`, `requireOverReach` (`agent/tokens.ts:104`, `:196`) | exempt (it reveals a secret) | Yes, `createAgentToken` or `issueUserToken` |
| Token | `update_token`, `revoke_token`, `rotate_token`, `set_agents_paused` | `/agent/tokens/:id` and `/agent/pause` | `/manage/tokens/*` | two schemas each | service | exempt | Yes |
| Site | `create_site` | `POST /sites` | `/manage/sites/create` | two schemas | service `createSiteAs` (`multisite/site-admin.ts:26-30`, an inline `isOperator`) | exempt | Yes |
| Settings | `update_settings` | `PATCH /settings` | `/manage/settings/update` | `settingsPatchSchema`, and a snake_case copy for tokens | service `updateSettings` (`settings.ts:43`) | snapshot | Yes |
| Mail | `start_google_mail_connect`, `send_test_email` | `/settings/mail/google/start`, `/settings/mail/test`; the OAuth callback is a browser route | `/manage/mail/google/start`, `/manage/mail/test` | two schemas | service (`gmail.ts:125`, `email.ts:119`) | exempt | Yes; tokens cannot finish the browser callback |
| Backup | `create_backup`, `create_backup_key`, `update_backup_settings` | `/backups`, `/backups/key`, `/backups/settings` | `/manage/backups/*` (the key runs `GuiSite.backupKey`, `admin-operations.ts:1149`) | two schemas | service `requireBackupRight` (`backup.ts:512`) | exempt, exempt, snapshot | Yes. Restore is the offline command, as ADR 0028 says |
| Domain | `change_domain` | `POST /domains` | `/manage/domains/change` | two schemas (`reason` in the GUI is `fail_reason` for tokens) | service `requireAdmin` plus an inline `isOperator` for confirm and fail (`multisite/domain-admin.ts:56-60`) | exempt | Yes |

The pattern: content goes through one service and one validation path, which is healthy. Access settings, the alert address and media rules are where the doors disagree, because their rules sit in handlers.

## 2. Business logic outside the core

| Measure | Count | Command |
| --- | --- | --- |
| Authorisation calls outside `invoke()` | 263, in seven places (F2) | A3 |
| of which in registry handler modules | 77 in 13 files | A3 |
| of which in the browser | 36 in 19 files | A3 |
| Authorisation wrapper functions | 33 under 24 names; `need()` 8 times | A4 |
| Operations with the same rule in the GUI and the token handler | 14 | F2 |
| `isOperator` uses | 89 in 29 server files (21 read an actor's flag); 19 in 10 app files | A5 |
| Raw role comparisons outside `shared/roles.ts` | 7 in `server/`, 2 in `app/` | A5 |
| Error messages raised in two or more files | 18 | A12 |
| Database access from HTTP adapters | `auth/me.get.ts` 3, `demo/reset.post.ts` 3, `00.agent-aliases.ts` 1. All allowlisted | A6 |
| Database access in handler modules | `gateway.ts` 6, `chat-ops.ts` 5 (two of them writes), `agent/media.ts` 5 | A6 |
| Route-level Zod schemas outside the allowlist | 19 | A10 |
| Writes of snapshot-kind data outside `invoke()` | 7 calls in `kits/apply.ts`, plus `scripts/publish-kit.ts` | F5 |
| Script files that import services | 21 of 29, none through `invoke()` | A13 |

## 3. Parity gaps

### The agent cannot do it (the person can)

| Gap | Where | Status |
| --- | --- | --- |
| Page OT: `apply_page_ops`, `undo_page_op`, `list_page_ops` | GUI only | Deliberate, ADR 0033 |
| Finish a Google mail connection | OAuth callback, `settings/mail/google/callback.get.ts` | A browser flow. Start and disconnect are operations |
| Connect the xAI sign-in | device flow, `settings/ai/xai/{start,poll,cancel}` | A browser flow. Disconnect is an operation |
| One's own password, one's own two-factor, accepting an invite | `auth/**` | Credentials for the person only. Resetting someone else's two-factor is an operation (ADR 0032) |
| Upload a large file | GUI multipart up to the builder's 500 MB cap; `upload_media` carries 20 MB a call | Transport limit (ADR 0013, 7 December amendment) |
| Draft preview HTML | `preview/**` | Agents use `preview_change` and `preview_screenshot` |

No agent gap breaks ADR 0005. Each is a browser flow, a person's own credential, a transport limit, or ADR 0033.

### The person cannot do it in the GUI (the agent can)

| Gap | Evidence |
| --- | --- |
| Memory: list, add, delete, accept | routes exist (`memory/*`), no screen; `chat-ops.ts:203` points people to a screen that does not exist |
| Notifications | `notifications/index.get.ts` has no caller in `app/` |
| Forgot password | `auth/password/*` has no caller in `app/` |
| Version lists for the brand, page types and site parts | three routes with no caller in `app/` |
| Site-wide find and replace, find links, import a photo from an address, scaffold or check a plugin | MCP and REST only: `search_content`, `find_links`, `replace_link`, `import_media`, `scaffold_plugin`, `validate_plugin` |
| The assistant on Page types and Brand (ADR 0012) | no GUI caller, and the tasks name missing tools (F7) |

### Same operation, different rules

See F4.

### Registry against routes against GUI calls

- 163 operations are MCP and REST tools. None is limited to only one of those two doors.
- The GUI's 135 `invoke` routes reach 127 distinct operations. 37 tools have no GUI handler (probe B4). 129 operations have one, and 2 of those (`discard_change`, `undo_change`) have no route.
- 14 builder routes have no caller in `app/`: the four `/submit` aliases, three version lists, four memory routes, the notifications list and the two password reset routes.
- The six twin reads in F8 exist because the GUI and the agents asked for different shapes of the same data.

## 4. Consistency and standards

| Topic | State | Evidence |
| --- | --- | --- |
| Error shape | One envelope; good | `AppError.toBody()` (`errors.ts:51-53`); `structuredError` adds `recovery` and `next` |
| One schema per operation, shared by all clients | No: 123 operations have two or more | F3 |
| Validation at the boundary | Twice for 19 routes | F10 |
| Type discipline | Strong in services; erased in the registry | F3, Appendix A14 |
| `event.context` | Six untyped keys | F10 |
| Naming | Drifts across layers | F8 |
| Module boundaries | The core registry lives in `server/services/agent/`, mixed with token code, GUI handlers and door plumbing | F3 |
| Dead code | 16 unreferenced exports, review-era branches, phantom tool names | F9 |
| Test style | Behaviour against real SQLite and real HTTP, no mocks; parity coverage thin | F6 |
| Transactions | Services use `inTx` (54 calls in 22 files); the write and its undo record are not in one transaction; no transaction can span `install.db` and a site file (ADR 0021 accepts that) | F5 |
| Idempotency | None for writes | F10 |

## 5. Where ADRs 0035 to 0038 land

| Concern | Today | Home in the target design | When in the plan | Change to its migration order |
| --- | --- | --- | --- | --- |
| ADR 0035, the policy module | 263 checks in seven places; none in `invoke()` | `server/services/policy/`, called by `invoke()` for every principal. Operations declare a `right` and target rules as data | PR 3 (matrix), PR 4 (gate), PR 5 (ratchets), PR 18 (capabilities) | Split 0035 step 2 into three PRs: the parity test first, then the gate, and capabilities later |
| ADR 0035, one authority for people | `users` rows, `identities` and the `syncPeople` loop; two invite implementations | `server/services/people/`: identities, memberships, invites, deactivation | After PR 9 | Do the people area first (PR 9), so step 3 edits one handler per operation instead of three |
| ADR 0035, site-admin scope and operator rules | 21 places in services and routes read an actor's operator flag (Appendix A5) | Target rules in the policy module (role ceiling, operator only, not self, site-admin scope) | After 0035 step 3 | None |
| ADR 0036, token lifecycle | Rules in `agent/tokens.ts`; expiry decided once since #286 (`agent/token-expiry.ts`) | `server/services/tokens/`: mint, expiry, revoke, promotion pause, authenticate. The policy module reads a token's narrowing as data | PR 10. The promotion pause after 0035 step 3 | The promotion pause waits for one authority for people, so the operator grant happens in one place |
| ADR 0037, mail per site | `resolveMailer(ctx)` reads the environment and the site's secrets (`email.ts:54-61`) | `server/services/mail/`: site mailer, then install mailer. The install mailer's settings are operations on every door | After 0035 step 5, as 0037 says | None, but build the install mailer as registry operations from the start, with no GUI-only route |
| ADR 0038, the audit log | 129 `audit()` calls and 4 raw inserts; three channel names; provenance on `ActingAs`; the open items in ADR 0038's follow-ups (no row for an accepted invite or a password reset, no channel column, no triggers) | `server/services/audit/`: `audit()` reads the call context (operation, channel, token, reason). Each operation declares its allowlisted fields | After PRs 6 and 7 | Later, and smaller: the call context supplies the operation, channel, token and reason for every row, so no writer passes them by hand |

## PR plan

One change per PR. Subtraction comes before addition, and the steps that make later work cheaper come first. Steps marked "ADR" are already planned in those records and are placed here for order only.

Sizes: S changes one or two modules (under about 300 lines). M changes a few modules (about 300 to 1,000 lines). L is more.

Spencer's decision of 15 December 2026 (ADR 0039) makes the router merge part of the plan, not an option. It moves from the end to PR 8, before the areas. Each area PR (9 to 17) then deletes that area's builder routes, GUI handlers and GUI schemas, and points the app at the REST paths and bodies.

| # | PR | Size | Risk | Removes | Verified by | Depends on |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `updateUser` checks `users.manage` for every principal (open as [#288](https://github.com/unkn0wn1/skewstone/pull/288)) | S | Low | the GUI-only copy (`gui-admin.ts:191`) | `tests/update-user-rights.test.ts`: publisher and editor tokens get `forbidden` over MCP and REST and nothing is written; admin tokens and the GUI unchanged. Red-team row RT3 cites it | – |
| 2 | Delete dead code | S | Low | 16 unreferenced exports; the `in_review` branches and the four `withdrawPending*` copies (the enum value stays until a contract migration); the four `/submit` aliases (two API tests move to `/publish`); five phantom chat tool names; `CORE_MCP_TOOLS`; `settlePendingReviews` and its test | `npm run typecheck`, `npm test`, `npm run test:api` and e2e unchanged | – |
| 3 | Generated cross-door role matrix (probe B2 as a test) | M | Low (test only) | nothing yet. The nine hand-written parity files become redundant and go in PRs 9 to 17 | The matrix. Known divergences live in one file that may only shrink | 1 |
| 4 | `invoke()` calls `authorise()` for every principal: ADR 0035's policy module, first slice | M | Medium: a handler that allowed more than its declared right starts refusing | `need()` (8 copies, 53 calls), `operationRight`, `RIGHT_OVERRIDE`, `canCallAsActor`. The four docs and three comments in F2 become true | Matrix divergences for rights fall to zero; unit, API and e2e suites | 3 |
| 5 | Static boundary ratchets | S | Low | `tests/api-v1-thin-adapters.test.ts` (folded in) | Each count is fixed at today's value; a new offender fails | 4 |
| 6 | Call context and one channel name | M | Medium | `ActingAs.agent` and `aiSessionId` (27 reads), `Via`, `viaOf`, `PrincipalVia`, the 30 hard-coded `'rest'` labels, and `SignedInAgent` as a handler argument (handlers read `ctx.call`, so one handler serves a session and a token) | Audit tests (no token secret in audit); new test that an MCP call is recorded as `mcp` | 4 |
| 7 | The write, its undo record and its audit row in one transaction | M | Medium | the gap in `runWithSnapshotUndo`; the two-write media route | Fault test: if recording undo fails, the write rolls back. Async writes split into prepare and commit | 6 |
| ADR | ADR 0038: triggers, field allowlist, retention, the four raw inserts | M | Medium | 4 raw inserts | ADR 0038's tests | 6, 7 |
| 8 | One REST API: the registry's router serves bearer and session-cookie callers (the CSRF check on cookies, never both on one request); the old paths stay as aliases | M | Medium: bearer calls arrive at a new path, so the Cloudflare Access bypass moves (ADR 0039, open question 2). Amended 16 Dec 2026 (ADR 0042): the token door stays at `/agent/*`, so no Access bypass moves and no Cloudflare change is needed | the separate agent REST door (`server/routes/agent/v1/[...slug].ts`) | API and MCP contract tests on the new paths; the old paths still answer. Added 16 Dec 2026 (ADR 0042): a cookie session on `/agent/*` is refused; a bearer token on `/api/v1/*` gets 401; a cross-site write to `/api/v1` without a valid CSRF check (the Origin check) is refused | 4, 6 |
| 9 | People and access: one handler, one schema | M | Medium | GUI handlers and schemas for users, invites and two-factor reset; the admin parity file | Matrix rows on every door | 8 |
| ADR | ADR 0035 step 3 (one authority for people), then step 4 (site-admin scope) | per ADR 0035 | | the `syncPeople` loop, the write in middleware, the second invite implementation | per ADR 0035 | 9 |
| 10 | Tokens: one handler, one schema | M | Medium | the GUI token schemas, so `create_token` has one input as well as one expiry rule | Matrix; `tests/agent-token-expiry.test.ts` | 9 |
| ADR | ADR 0036: pause on promotion | S | Low | | per ADR 0036 | 0035 step 3 |
| 11 | Settings, secrets, mail, AI, personality, alerts | M | Low | GUI schemas. Redaction is declared once on the output, which fixes `get_agent_alerts` | Matrix; a redaction test on both operations | 8 |
| ADR | ADR 0035 step 5 (Global settings), then ADR 0037 (install mailer) | per ADRs | | | per ADRs | 11 |
| 12 | Brand and page types | M | Medium | GUI inputs: whole-document saves become their own operations (`replace_brand`, `replace_page_type`) on every door | Matrix; brand and page-type e2e specs | 8 |
| 13 | Plugins | M | Medium | GUI schemas and the `GuiPlugins` handlers | Matrix; plugin e2e specs | 8 |
| 14 | Site operations: redirects, embeds, memory, backups, jobs, system, domains, sites, releases | M | Low | GUI schemas; the `embed_screen` twin | Matrix | 8 |
| 15 | Media | M | Medium | the copied alt-text rule; per-door upload rules (Spencer picks one) | Matrix; media e2e specs | 8 |
| 16 | Content and changes: pages, sections, nav, publish, undo | L | High | the five other twins; GUI content schemas; the raw page-type write in chat `create_draft` | Matrix; editor and publish e2e specs; golden tests unchanged | 7, 8 |
| 17 | Chat adapter | S | Low | `CHAT_ALIASES`; `checkToolCall` becomes chat-focus narrowing in the policy module | Chat parity tests | 16 |
| 18 | Capabilities and affordances: the browser stops deciding | M | Medium | the logic in `page-actions.ts`, `area-visibility.ts` and `plugin-actions.ts`; 36 checks and 19 operator reads in `app/` | The static ratchet for `app/` reaches zero; e2e | 4 (can run beside 9 to 17) |
| 19 | Kit apply through `invoke()` | S | Low | the seven direct service writes in `kits/apply.ts` | Applying a kit to an existing site records undo; the demo golden is unchanged | 12, 14, 16 |
| 20 | The CLI as a REST client | S | Low | direct service writes in `agent-token`, `reset-2fa`, `site` and `publish-kit`; bootstrap tools call `invoke()` with `system` | Script tests; the ratchet on `scripts/**` reaches its allowlist | 8, 19 |
| 21 | Retire the old paths, one release after PR 8 | S | Low | the `/agent/v1` alias, the last builder routes, the retired tool names. Amended 16 Dec 2026 (ADR 0042): `/agent/v1` is the permanent token door and stays; PR 21 removes the last builder routes and the retired tool names | API and e2e suites (39 test files name builder routes today); no route file outside the allowlist | 9 to 20 |
| ADR | ADR 0035 step 6 (contract) | per ADR 0035 | | | per ADR 0035 | 0035 steps 3 to 5 |
| 22 | Optional: idempotency keys on create, mint, invite and publish | M | Low | – | A retry test | 7 |

**Why this order.**

- PR 1 closes a live escalation in one small change. It is a stopgap. PR 4 removes the cause.
- PR 2 shrinks what every later PR has to read and move, and changes no behaviour.
- PR 3 is the safety net for everything after it. The probe took about 70 seconds for 326 calls with a fresh world per call. The test should build one world per role and roll each call back in a savepoint, so it stays fast as it grows to every role and door.
- PR 4 is the root cause. It comes before the area PRs, so each area PR deletes checks instead of moving them.
- PRs 6 and 7 make undo and audit uniform before any area is rewritten, so no area is rewritten twice.
- PR 8 merges the routers before any area moves, so each area PR deletes its builder routes and GUI handlers instead of keeping two ways in. It needs PR 6, because the one router calls the same handler for a session and for a token.
- People and access go first among the areas because they carry the security rules and unblock ADR 0035 steps 3 and 4.
- Content goes last among the areas because it is the largest and the best covered by golden and e2e tests.
- Kit apply (PR 19) and the CLI (PR 20) come after the areas whose operations they call.

**Interactions with work in flight.**

- #284, #283 and #286 merged while this review was written. It is rebased on them, and its counts were re-run.
- [#270](https://github.com/unkn0wn1/skewstone/pull/270) (ADR 0034, Columns) adds a row to `docs/decisions/README.md`, as this review does, so that table may conflict.
- The template library plan (`docs/plans/2026-12-template-library-plan.md`) changes `gateway.ts` and `operations.ts` in its PRs 6, 21 and 22. Land those before PR 16, or rebase PR 16 on them. Its PR 21 (kits on existing sites) should apply a kit through `invoke()` (PR 19 here), so each step keeps its undo row (F5).

## Appendix A: commands

Run from the repository root. Counts are for `61e1113`. They match `38f767a`, except that #286 added one unit test file.

**A1. No Rust.**

```bash
git ls-files '*.rs' | wc -l                              # 0
git ls-files 'Cargo.toml' '**/Cargo.toml' | wc -l        # 0
```

**A2. Doors and registry.**

```bash
find server/api -name '*.ts' | wc -l                                         # 168
grep -l "invoke(" $(find server/api -name '*.ts') | wc -l                    # 135
find server/api -name '*.ts' -print0 | xargs -0 cat | wc -l                  # 1660
rg -c "^gui\('" server/services/agent/operations.ts                          # 103
rg -c "^enableChatOnAdmin\('" server/services/agent/operations.ts            # 3
rg -c "run: .*Gui[A-Z][a-zA-Z]*\.|run: async .*Gui[A-Z][a-zA-Z]*\." \
  server/services/agent/admin-operations.ts server/services/agent/operations.ts   # 17 + 17 = 34
rg -c "agentPrincipal\(agent, 'rest'\)" server/services/agent/*.ts                # 17 + 13 = 30
```

Handler and schema counts, levels and undo kinds come from probe B4.

**A3. Authorisation calls.**

```bash
P='\b(can|canOnSite|canCallOperation|canCallAsActor|canEditSite|canShareSubject|need|needRead|require|requireActorCanEdit|requireAdmin|requireAdminPerson|requireBackupRight|requireCan|requireConfigurer|requireEdit|requireInstaller|requireManage|requireManager|requireOverReach|requireRight|requireTokenAdmin|requireUserTokensAccess|assertCanRead|assertMayUndoContentChange)\('
rg -n -e "$P" server app shared --glob '*.ts' --glob '*.vue' \
  | rg -v -e '^[^:]+:[0-9]+:\s*(export )?(async )?function ' -e '^[^:]+:[0-9]+:\s*import ' -e '^[^:]+:[0-9]+:\s*(//|/\*|\*)' \
  | wc -l                                                                    # 263
```

Group the same output by path to get the table in F2.

**A4. Authorisation wrappers.**

```bash
rg -n "^(export )?function (need|needRead|require|require(ActorCanEdit|Admin|AdminPerson|BackupRight|Can|Configurer|Edit|Installer|Manage|Manager|OverReach|Right|TokenAdmin|UserTokensAccess)|assertCanRead|assertMayUndoContentChange|canEditSite|canShareSubject|canCallAsActor|canCallOperation|canOnSite)\(" server shared
# 33 definitions, 24 names; 8 of them are need()
```

**A5. Operator flag and raw role comparisons.**

```bash
rg -c '\bisOperator\b' server --glob '*.ts' | awk -F: '{s+=$2} END {print s}'   # 89 (29 files)
rg -c '\bisOperator\b' app | awk -F: '{s+=$2} END {print s}'                     # 19 (10 files)
rg -n "(actor|principal\.actor|a|who|me|caller)\.isOperator\b" server --glob '*.ts' | rg -v "isOperator:" | wc -l   # 21
rg -n "\.role (===|!==) '(admin|editor|publisher|none)'|\batLeast\(|\beffectiveRole\(" server --glob '*.ts'   # 7
```

**A6. Database access in adapters and handler modules.**

```bash
rg -c -e 'ctx\.db\b|\.prepare\(|drizzle-orm|db/schema|\$client' server/api server/routes server/middleware server/utils --glob '*.ts'
rg -c -e 'ctx\.db\b|\.prepare\(' server/services/agent/gateway.ts server/services/agent/chat-ops.ts server/services/agent/media.ts
```

**A7. Audit writers.**

```bash
rg -c "\baudit\(ctx|\baudit\([a-zA-Z]" server --glob '*.ts' | rg -v "services/audit.ts:" | awk -F: '{s+=$2} END {print s}'   # 129 (44 files)
rg -n "INSERT INTO audit_events" server --glob '*.ts'                                                                       # 4
```

**A8. Parity test coverage.** Uses the operation list from probe B4 (`/tmp/probe/registry.tsv`, first column).

```bash
rg -o -I -N "'[a-z][a-z_]+'" tests/agent-gui-*parity.test.ts tests/agent-chat-parity.test.ts | tr -d "'" | sort -u > /tmp/names.txt
cut -f1 /tmp/probe/registry.tsv | sort -u | comm -12 - /tmp/names.txt | wc -l                                  # 28 of 170
awk -F'\t' '$2!="read"{print $1}' /tmp/probe/registry.tsv | sort -u | comm -12 - /tmp/names.txt | wc -l        # 13 of 101
```

**A9. Unreferenced exports.**

```bash
rg -o -N --no-heading "^export (async )?function ([A-Za-z0-9_]+)" server shared --glob '*.ts' -r '$2' | sort -u |
while IFS=: read -r file fn; do
  n=$(rg -w -c --no-filename "$fn" server shared app scripts tests packages --glob '*.ts' --glob '*.vue' | awk '{s+=$1} END {print s+0}')
  [ "$n" -le 1 ] && echo "$file $fn"
done | wc -l                                                                                                    # 16
```

**A10. Route-level schemas.**

```bash
grep -ln "from 'zod'\|parseBody(event, \|parseQuery(event, " $(find server/api -name '*.ts') \
  | grep -v "/auth/\|/demo/\|/preview/\|/xai/\|google/callback\|ai/sessions\|ai/status" | wc -l               # 19
```

**A11. Draft engines.**

```bash
rg -l "baseRevision > " server/services --glob '*.ts'                                                          # 4 files
rg -n "^(export )?function (withdrawPending|seal[A-Za-z]+ForPublish)\b" server/services --glob '*.ts'          # 3 + 4
```

**A12. Error messages raised in two or more files.**

```bash
rg -o -N --no-heading "new AppError\('[a-z_]+', '[^']{20,}'|forbidden\('[^']{15,}'\)" server --glob '*.ts' \
  | sed -E "s/^([^:]+):(.*)$/\2\t\1/" | sort -u | cut -f1 | sort | uniq -c | awk '$1>1' | wc -l               # 18
```

**A13. Scripts and tests.**

```bash
rg -l "server/services" scripts --glob '*.ts' | wc -l     # 21 of 29 (find scripts -name '*.ts' | wc -l)
rg -l "invoke\(" scripts --glob '*.ts' | wc -l            # 0
rg -l 'vi\.mock\(' tests | wc -l                          # 0
find tests -name '*.test.ts' -not -path 'tests/api/*' -not -path 'tests/e2e/*' | wc -l   # 257
```

**A14. Types.**

```bash
rg -c ':\s*any\b|<any>|\bas any\b|\bany\[\]' server --glob '*.ts' | awk -F: '{s+=$2} END {print s}'   # 4
rg -c "as Operation\['run(Gui|Chat)?'\]" server --glob '*.ts' | awk -F: '{s+=$2} END {print s}'      # 105
rg -c '@ts-ignore|@ts-expect-error|@ts-nocheck' server shared app | wc -l                             # 0
```

## Appendix B: probes

Each probe was a throwaway Vitest file in `tests/`, run with `npx vitest run <file>` against in-memory SQLite through `tests/agent-helpers.ts`. None is committed. B2 is the shape PR 3 turns into a test.

**B1. `update_user` on each door, as a publisher.** MCP goes through `handleRpc` (`tools/call`, then `call_tool`). REST and the GUI go through `invoke()` with `agentPrincipal(agent, 'rest')` and `guiPrincipal(publisher)`. Output:

```text
mcp publisher self -> admin: ok | stored role after: admin
rest publisher self -> admin: ok | stored role after: admin
gui publisher self -> admin: forbidden | stored role after: publisher
```

The same probe with an editor's token over REST:

```text
TOKEN editor demotes admin2: ok admin2 role now publisher
TOKEN editor deactivates admin: ok
```

**B2. Role matrix.** For each of the 163 MCP and REST tools, and for each of a publisher's and an editor's draft tokens, take a fresh world, compare `canCallOperation()` (what `list_ops` shows) with the result of calling the tool with its documented example, with ids swapped for real ones. 326 calls in about 70 seconds.

```ts
for (const role of ['publisher', 'editor'] as const) {
  for (const o of OPERATIONS.filter((o) => onSurface(o, 'mcp') || onSurface(o, 'rest'))) {
    const w = await world()
    const t = createAgentToken(w.ctx, role === 'publisher' ? w.publisher : w.editor, { name: role, access: 'draft' })
    const agent = authenticateAgent(w.ctx, t.secret, null)
    const listed = canCallOperation(agent, o)
    const result = await code(() => callOperation(w.ctx, agent, o.name, withRealIds(o.doc.example.input, w)))
    rows.push([role, o.name, listed ? 'listed' : 'hidden', result])
  }
}
```

| Role | Hidden by `list_ops` | Refused | `not_found` (lookup before the right) | Feature flag before the right | Succeeded |
| --- | ---: | ---: | ---: | ---: | --- |
| publisher | 83 | 75 | 6 (`remove_menu_item`, `rename_menu_item`, `set_menu_item_tile`, `set_banner`, `set_header`, `set_footer`) | 1 (`disconnect_xai_login`) | `update_user` |
| editor | 49 | 47 | 0 | 1 (`disconnect_xai_login`) | `update_user` |

The site-part tools refuse a publisher once the target exists (re-run with a real footer and menu item: `set_footer forbidden`, `remove_menu_item forbidden`). Four listed calls, on three tools, were refused because their examples need more than the base right (`create_pages` with menu entries, `add_memory` with site scope, `decide_plugin` on a pending plugin). Those are target rules.

**B3. Alert address.** After an admin sets `https://hooks.example.org/secret-path-abc123`:

```text
token get_settings url: https://hooks.example.org/… (path hidden)
token get_agent_alerts url: https://hooks.example.org/secret-path-abc123
gui get_settings url: https://hooks.example.org/secret-path-abc123
```

**B4. Registry shape.** Walk `allRegisteredOperations()`:

```text
total 170: OPERATIONS 163 (ADMIN_OPERATIONS 92), chat only 4, GUI only 3
levels: read 69, draft 38, decide 6, manage 57
undo: snapshot 36, draft 33, exempt 32
handlers: run 27, run+runGui 125, run+runChat 14, run+runGui+runChat 4
inputs: input 47, input+guiInput 120, input+guiInput+chatInput 2, input+chatInput 1
MCP and REST tools with no GUI handler (37): get_site, list_ops, describe_op, run_checks, preview_screenshot,
  get_site_part, list_components, list_page_types, search_content, find_links, list_changes, get_change,
  preview_change, edit_text, remove_link, replace_link, insert_rich_text, edit_component, set_block_css,
  add_component, remove_component, move_component, set_page_details, remove_menu_item, add_menu_item,
  rename_menu_item, set_menu_item_tile, set_banner, set_header, set_footer, import_media, get_media_import,
  publish_change, scaffold_plugin, validate_plugin, install_plugin, list_embeds
```

**B5. Chat task tools.** For each tool name in `TASKS` (`shared/ai-tasks.ts`), resolve it through `registryNameForChatTool` and look it up in `OPERATION_BY_NAME`. Not registered: `get_template`, `set_template_rules` (page-type task), `set_brand_tokens`, `list_themes`, `run_contrast_checks` (brand task).

**B6. Async writes.** A write counts as async when its handler awaits, or calls one of the 73 functions `server/services` exports as `async`. That gives 8 of 101, a lower bound: `upload_media`, `undo_change`, `test_ai_connection`, `install_plugin_from_repository`, `decide_plugin`, `restore_page_from_bin`, `rollback_site`, `install_plugin_archive`.
