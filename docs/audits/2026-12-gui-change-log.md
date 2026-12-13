# GUI change log audit (12 December 2026)

**Scope:** Every builder write. Registry ops with `allowGui` / `runGui`, `GUI_ONLY_OPERATIONS` writes, and mutating `server/api/v1` routes that do not call `invoke`.
**Rule:** ADR 0005 (one path through `invoke()` / `OPERATIONS` / `can()`) and ADR 0029 (every write is a content change, a snapshot change, or an explicit exempt).
**Guard:** `tests/gui-shared-op.test.ts`. It fails when a GUI registration of a shared op stops reaching `runInChange` while the token `run` does, and when a GUI write is not a snapshot, an exempt reason, the draft pipeline, or a content change. The locked bypass list is empty.

## How a row is classified

| Class | Rule |
| --- | --- |
| (a) | The GUI handler is the shared op, and the undo record for that op is written. Snapshot ops get the row from `invoke` (`server/services/agent/operations.ts:2305`, `runWithSnapshotUndo`). Draft ops whose token `run` and GUI `runGui` call the same draft service, with no `runInChange` on either side, are the draft pipeline ADR 0029 names (brand, page types, builder page OT, site-part autosave, `add_site_part`, `restore_page_version`). |
| (b) | The handler writes durable state and does not write a `changes` row, and the op is not exempt. |
| (c) | `undo.kind === 'exempt'` with a permanent reason, or an allowlisted HTTP route whose reason is that same exempt class (credential, OAuth, mail, irreversible sandbox). |

Reads are omitted. `review_approve_removed` and `review_send_back_removed` throw `invalid_state` and write nothing. They stay GUI-only because the builder routes still call them, and they are not tools. Preview `POST` routes render HTML and do not store a draft (`server/api/v1/preview/render.post.ts:13`). AI session routes are the chat transport. Tool calls inside a turn already use `invoke(chatPrincipal)` (`server/api/v1/ALLOWLIST.md:17`).

## Counts

| Class | Registry writes | Allowlisted HTTP writes | Total |
| --- | ---: | ---: | ---: |
| (a) shared op, right record | 48 | 0 | 48 |
| (b) write, no change row | 0 | 0 | 0 |
| (c) documented exempt | 28 | 13 | 41 |
| **Total** | **76** | **13** | **89** |

`discard_change` and `undo_change` have been GUI writes since the session content change landed. They are the change log, so they are (a), and the registry total includes them. There are no (b) rows.

## (a) Content change, same `runInChange` both sides

`create_page`, `build_page_brief`, `discard_change` and `undo_change`. A session author has `tokenId` null and the same targets, kind and status as a token. Publish of a page or site part, from a session or a token, sends that caller's one open content change when the change includes the target (`changes.ts` `publishOwnedChangeOr`). That row can reach `published`, and `undo_change` can take a created page offline. No second snapshot is written for that publish.

| | |
| --- | --- |
| `create_page` GUI | `server/services/agent/gui-content.ts:154` `runInChangeAs` |
| `create_page` token | `server/services/agent/gateway.ts:880` `runInChange` |
| `build_page_brief` | `server/services/page-brief.ts:528` `runInChangeAs` for both authors |
| Proof | `tests/gui-content-change.test.ts` |

## (b) Needs a decision

None.

## (a) Snapshot via `invoke`

`run` and `runGui` both perform the write. `invoke` captures and inserts the snapshot row for a session and for a token (`operations.ts:2305` and `:2331`).

`update_settings`, `update_soul`, `approve_soul_proposal`, `reject_soul_proposal`, `set_agent_alerts`, `invite_user`, `update_user`, `update_token`, `set_agents_paused`, `publish_brand`, `publish_page_type`, `publish_page`, `publish_site_part`, `install_plugin_from_repository`, `set_plugin_enabled`, `remove_plugin`, `save_plugin_settings`, `set_plugin_css`, `decide_plugin`, `set_component_style`, `create_redirect`, `delete_redirect`, `create_embed`, `delete_media`, `delete_page`, `unpublish_page`, `add_memory`, `delete_memory`, `create_preview_link`, `upload_media`, `approve_media_crop`, `archive_embed`, `accept_memory`, `update_backup_settings`, `set_alt_text`, `set_media_focal_point`, `install_plugin_archive`.

`publish_page` and `publish_site_part` capture the prior live version, or not live, at publish. `undo_change` restores that version, or takes a first publish offline, and refuses if a later publish overwrote it. The snapshot is not written when the caller already has exactly one open content change that includes the target: that publish is `publish_change`. Proof: `tests/gui-publish-snapshot.test.ts`.

## (a) Draft pipeline, same service both sides

No `changes` row at edit time. ADR 0029 treats the draft (and, for pages, the OT op) as the undo record. Publish of brand, page types, pages and site parts is a snapshot op in the list above. The `edit_site_part` autosave is the same pipeline: the draft document is the record, and `publish_site_part` is what `undo_change` restores.

| Op | Shared service |
| --- | --- |
| `edit_brand` | `editBrand` |
| `define_page_type` | `createTemplateDraft` |
| `update_page_type` | `editTemplate` |
| `restore_page_version` | `restoreVersion` |
| `add_site_part` | `addSitePart` |
| `edit_site_part` | `editSitePart` (autosave replaces the draft; no content change per save) |
| `apply_page_ops` | `applyPageOps` (GUI-only, undo is `undo_page_op`) |
| `undo_page_op` | `undoOp` |

## (c) Registry exempt

`change_domain`, `create_site`, `write_secret`, `send_test_email`, `test_ai_connection`, `start_google_mail_connect`, `disconnect_google_mail`, `disconnect_xai_login`, `create_token`, `rotate_token`, `revoke_token`, `remove_plugin_data`, `create_backup`, `revoke_preview_link`, `revoke_all_preview_links`, `admin_undo_change`, `suggest_media_alt`, `suggest_media_alt_batch`, `rollback_site`, `start_page_brief`, `answer_page_brief`, `test_agent_alerts`, `reset_user_totp`, `issue_user_token`, `create_backup_key`, `restore_page_from_bin`, `checkpoint_page`, `add_review_comment`.

Each reason is the `undo` on that op. They match ADR 0029 (credential, external side effect, billable call, an undo that is itself the undo path, or additive history and conversation that never change the published output). `checkpoint_page` seals a named version (`gui-content.ts:177`). `add_review_comment` appends a comment (`gui-content.ts:224`). Neither changes the published page or site part.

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
