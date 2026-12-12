# GUI change log audit (12 December 2026)

**Scope:** Every builder write. Registry ops with `allowGui` / `runGui`, `GUI_ONLY_OPERATIONS` writes, and mutating `server/api/v1` routes that do not call `invoke`.
**Rule:** ADR 0005 (one path through `invoke()` / `OPERATIONS` / `can()`) and ADR 0029 (every write is a content change, a snapshot change, or an explicit exempt).
**Guard:** `tests/gui-shared-op.test.ts`. It fails when a GUI registration of a shared op stops reaching `runInChange` while the token `run` does.

## How a row is classified

| Class | Rule |
| --- | --- |
| (a) | The GUI handler is the shared op, and the undo record for that op is written. Snapshot ops get the row from `invoke` (`server/services/agent/operations.ts:2269`, `runWithSnapshotUndo`). Draft ops whose token `run` and GUI `runGui` call the same draft service, with no `runInChange` on either side, are the draft pipeline ADR 0029 names (brand, page types, builder page OT, `add_site_part`, `restore_page_version`). |
| (b) | The handler writes durable state and does not write a `changes` row, and the op is not exempt. |
| (c) | `undo.kind === 'exempt'` with a permanent reason, or an allowlisted HTTP route whose reason is that same exempt class (credential, OAuth, mail, irreversible sandbox). |

Reads are omitted. `review_approve_removed` and `review_send_back_removed` throw `invalid_state` and write nothing (`server/services/agent/gui-content.ts:204` and `:208`). Preview `POST` routes render HTML and do not store a draft (`server/api/v1/preview/render.post.ts:13`). AI session routes are the chat transport. Tool calls inside a turn already use `invoke(chatPrincipal)` (`server/api/v1/ALLOWLIST.md:17`).

## Counts

| Class | Registry writes | Allowlisted HTTP writes | Total |
| --- | ---: | ---: | ---: |
| (a) shared op, right record | 41 | 0 | 41 |
| (b) write, no change row | 7 | 0 | 7 |
| (c) documented exempt | 26 | 13 | 39 |
| **Total** | **74** | **13** | **87** |

Of the 7 in (b), 2 are the same op on two paths and are the fix. 5 need a decision and are not changed here.

## (b) Two paths for one op

These are the rows `tests/gui-shared-op.test.ts` locks. The token `run` calls `runInChange`. The GUI handler does not.

### `create_page`

The token records a content change. The builder calls `createPage` and returns.

| | |
| --- | --- |
| Token `run` | `server/services/agent/operations.ts:741` calls `createPageFor` |
| Content change | `server/services/agent/gateway.ts:880` `runInChange` |
| GUI registration | `server/services/agent/operations.ts:1557` |
| GUI handler | `server/services/agent/gui-content.ts:150` calls `createPage` with no change row |
| Route | `server/api/v1/pages/index.post.ts:8` |

`server/services/page-brief.ts:526` states the split. ADR 0005 (12 December 2026 amendment) and ADR 0029 describe it as current behaviour. A page made in the GUI has nothing for `discard_change` or `undo_change` to find. A page made with a token does.

### `build_page_brief`

One function, two bodies. A token passes `agent` and gets `runInChange`. A session does not, and the builder path runs.

| | |
| --- | --- |
| Token `run` | `server/services/agent/operations.ts:1196` passes the agent |
| Fork | `server/services/page-brief.ts:531` token branch, `:544` session `createPage` plus `applyPageOps` |
| GUI handler | `server/services/agent/gui-misc.ts:79` calls `buildPageBrief` with no agent |
| Route | `server/api/v1/ai/page-briefs/[id]/build.post.ts:7` |

## (b) Needs a decision

These write state and are not exempt. They are not a second body of a token op that already calls `runInChange`, so this audit does not pick an undo shape for them.

| Op | What it writes | Evidence | Why it is not a mechanical fix |
| --- | --- | --- | --- |
| `publish_page` | Live page | Handler `server/services/agent/gui-content.ts:154`. Route `server/api/v1/pages/[id]/publish.post.ts:8` (and `submit.post.ts`, same op). Undo kind defaults to draft (`server/services/agent/operations.ts:1808`). | Builder page edits are OT (`apply_page_ops` / `undo_page_op`), which ADR 0029 names as the draft pipeline. Token publish is `publish_change` and needs an open content change the OT editor does not open. Choosing a `changes` row for every builder Publish is a product decision. |
| `publish_site_part` | Live site part | Handler `server/services/agent/gui-infra.ts:120`. Route `server/api/v1/site-parts/[id]/publish.post.ts:6`. | Same as `publish_page`, for menus, header, footer and banner. |
| `edit_site_part` | Draft document | Handler `server/services/agent/gui-infra.ts:118`. Route `server/api/v1/site-parts/[id]/ops.post.ts:7`. | The builder autosaves a full replace. Token edits (`edit_menu`, `edit_header`, `edit_footer`, `edit_banner`) are one `runInChange` per call. There is no per-op inverse, unlike page OT. Wrapping every autosave in a content change is a different undo than the token tools. |
| `checkpoint_page` | Sealed version | Handler `server/services/agent/gui-content.ts:156`. Route `server/api/v1/pages/[id]/checkpoint.post.ts:7`. | A named seal of the current draft. No exempt reason, and no defined undo. |
| `add_review_comment` | Comment row | Handler `server/services/agent/gui-content.ts:202`. Route `server/api/v1/reviews/[id]/comments.post.ts:7`. | Approvals are gone. The comment write has no undo story in ADR 0029. |

## (a) Snapshot via `invoke`

`run` and `runGui` both perform the write. `invoke` captures and inserts the snapshot row for a session and for a token (`operations.ts:2269` and `:2295`).

`update_settings`, `update_soul`, `approve_soul_proposal`, `reject_soul_proposal`, `set_agent_alerts`, `invite_user`, `update_user`, `update_token`, `set_agents_paused`, `publish_brand`, `publish_page_type`, `install_plugin_from_repository`, `set_plugin_enabled`, `remove_plugin`, `save_plugin_settings`, `set_plugin_css`, `decide_plugin`, `set_component_style`, `create_redirect`, `delete_redirect`, `create_embed`, `delete_media`, `delete_page`, `unpublish_page`, `add_memory`, `delete_memory`, `create_preview_link`, `upload_media`, `approve_media_crop`, `archive_embed`, `accept_memory`, `update_backup_settings`, `update_media`, `install_plugin_archive`.

## (a) Draft pipeline, same service both sides

No `changes` row at edit time. ADR 0029 treats the draft (and, for pages, the OT op) as the undo record. Publish of brand and page types is a snapshot op in the list above.

| Op | Shared service |
| --- | --- |
| `edit_brand` | `editBrand` |
| `define_page_type` | `createTemplateDraft` |
| `update_page_type` | `editTemplate` |
| `restore_page_version` | `restoreVersion` |
| `add_site_part` | `addSitePart` |
| `apply_page_ops` | `applyPageOps` (GUI-only, undo is `undo_page_op`) |
| `undo_page_op` | `undoOp` |

## (c) Registry exempt

`change_domain`, `create_site`, `write_secret`, `send_test_email`, `test_ai_connection`, `start_google_mail_connect`, `disconnect_google_mail`, `disconnect_xai_login`, `create_token`, `rotate_token`, `revoke_token`, `remove_plugin_data`, `create_backup`, `revoke_preview_link`, `revoke_all_preview_links`, `admin_undo_change`, `suggest_media_alt`, `suggest_media_alt_batch`, `rollback_site`, `start_page_brief`, `answer_page_brief`, `test_agent_alerts`, `reset_user_totp`, `issue_user_token`, `create_backup_key`, `restore_page_from_bin`.

Each reason is the `undo` on that op. They match ADR 0029 (credential, external side effect, billable call, or an undo that is itself the undo path).

## (c) Allowlisted HTTP writes

These routes do not call `invoke`. `server/api/v1/ALLOWLIST.md` keeps them off the registry. The reasons are the ADR 0029 exempt classes, or an install-local sandbox reset that is not a site change.

| Route | Why |
| --- | --- |
| `server/api/v1/auth/login.post.ts` | Session credential |
| `server/api/v1/auth/login/totp.post.ts` | Session credential |
| `server/api/v1/auth/logout.post.ts` | Ends the session |
| `server/api/v1/auth/invite/accept.post.ts` | Sets a password |
| `server/api/v1/auth/password/reset-request.post.ts` | Sends mail |
| `server/api/v1/auth/password/reset.post.ts` | Replaces a password |
| `server/api/v1/auth/totp/start.post.ts` | TOTP enrolment |
| `server/api/v1/auth/totp/confirm.post.ts` | TOTP enrolment |
| `server/api/v1/auth/totp/disable.post.ts` | TOTP reset |
| `server/api/v1/settings/ai/xai/start.post.ts` | OAuth device flow |
| `server/api/v1/settings/ai/xai/poll.post.ts` | OAuth device flow |
| `server/api/v1/settings/ai/xai/cancel.post.ts` | OAuth device flow |
| `server/api/v1/demo/reset.post.ts` | Install-local sandbox reset (`ALLOWLIST.md` `demo/**`) |
