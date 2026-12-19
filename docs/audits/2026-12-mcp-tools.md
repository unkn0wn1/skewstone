# MCP tools audit (December 2026)

**Scope:** All `191` tools in `OPERATIONS` (MCP / agent REST), plus GUI-only and chat-only registries for ADR 0005 parity.
**Method:** Registry dump from `server/services/agent/operations.ts` and `admin-operations.ts`; naming, undo class (ADR 0029), input casing, doc sections, example `safeParse`. Nested MCP input property names must be snake_case (contract asserts all `properties` keys).
**Contract test:** `tests/api/mcp-contract.test.ts` (official `@modelcontextprotocol/sdk` client against the built server over Streamable HTTP).
**Regenerate:** `npx tsx scripts/audit-mcp-tools.ts` (replaces the marked GUI-only table, counts and inventory).

## Findings (ranked)

### High

1. **`admin_undo_change` is GUI-only.** ~~MCP exposes `undo_change` for a token's own published changes. An admin cannot undo another principal's change over MCP.~~ **Fixed** in #171: shared `ADMIN_OPERATIONS` op with `settings.manage` / `can()`; GUI calls the same op.

2. **Nested camelCase in MCP input schemas.** ~~`update_settings.patch.*`, token rule targets, and `define_page_type.rules.*` mirrored stored JSON.~~ **Fixed** in #174: `mcpSnakeSchema` maps snake_case MCP inputs to camelCase storage; contract asserts nested property names.

3. **GUI-only manage/read tools with no MCP twin.** ~~Soul proposals UI~~ **Fixed** in #175. ~~Media crop and alt suggest~~ **Fixed** in #176 (`approve_media_crop`, `suggest_media_alt`, `suggest_media_alt_batch`, `media.upload` / `can()`). ~~Site domains~~ **Fixed** in #177: `list_domains` and `change_domain` are `ADMIN_OPERATIONS` (`settings.manage` / `can()`). ~~Sites~~ **Fixed** with person-scoped tokens (ADR 0031): `list_sites` is an ADMIN read with the default gate (every signed-in token passes it), returning the person's switcher list, and `create_site` is an ADMIN op with action `operator` (operators only, as in the builder). ~~Notifications~~ **Fixed** in #178: `list_notifications` is an OPERATIONS read with no role gate (the person's own rows). ~~Agent presets~~ **Fixed** in #179: `agent_presets` is an ADMIN read (`settings.manage` / `can()`). ~~Agent audit~~ **Fixed** in #180: `list_agent_audit` is an ADMIN read (`settings.manage` / `can()`), and the `requireAdmin` token ban on the change list, change read and change preview is gone (those stay builder screens, gated by `can()` alone). ~~Page briefs~~ **Fixed:** `start_page_brief`, `get_page_brief`, `answer_page_brief` and `build_page_brief` are OPERATIONS (`page.edit` / `can()`). Start and answer are exempt (a billable interview, nothing published). Build composes `create_page` (draft undo) and, when a type is saved, `define_page_type` (draft until `publish_page_type`). `get_media` is a shared read. `update_media` is gone: the builder calls `set_alt_text` and `set_media_focal_point`. The builder lists and settings screens are shared ops. Per-user token list and issue are `list_tokens` and `create_token`. `reset_user_totp` (`manage_users`) and `create_backup_key` (`manage_backups`) are shared ops: the same role check as the builder, exempt undo, and the backup key is returned once and kept out of the audit log. What stays GUI-only is the builder's live OT transport (ADR 0033).
   *Proposed fix:* One follow-up PR per family. Soul proposals and media suggest/crop are done. Next: multisite, if it is the same kind of change.

### Medium

4. **`tools/list` does not role-filter.** ~~By design (listing is not a permission). `list_ops` and `load_tools` filter. Clients that only read `tools/list?tools=all` show publishers admin schemas they cannot call.~~ **Fixed** in #172: `tools/list` uses `canCallOperation` (same predicate as `list_ops` / `load_tools`).

5. **Preview-link GUI/Agent schema twins.** ~~`GuiContentI.createPreviewLink` used `subjectType` / `subjectId`; agent twin used snake_case.~~ **Fixed** in #174: one snake_case schema; GUI HTTP and ShareLinks adapted.

6. **Chat-only `publish` / `create_draft`** sit beside MCP `publish_change` / `create_page`. Fine if docs stay surface-aware; confusing if mixed.
   *Proposed fix:* Keep chat-only. Ensure generated MCP/OpenAPI docs never list them (already true for `OPERATIONS`).

### Low

7. **`update_settings` still surfaces `workflow.selfApproval`** ~~in schema paths though ADR 0005 removed approval.~~ **Fixed** in #173: removed from schemas; strip on read / preprocess on patch.

8. **Error usefulness is generally good** (`code`, `message`, `recovery`, `next` via `structuredError`). The contract asserts the forbidden shape once.
   *Proposed fix:* Extend the contract to sample manage validation errors for `recovery`.

## GUI vs MCP schema twins

| GUI schema | MCP twin | Casing | Could one schema serve both? |
| --- | --- | --- | --- |
| ~~`GuiContentI.createPreviewLink` / Agent twin~~ | `create_preview_link` (shared) | snake | **Fixed:** one `GuiContentI.createPreviewLink` schema; GUI + MCP. |
| ~~`GuiContentI.listPreviewLinks` / Agent twin~~ | `list_preview_links` (shared) | snake | **Fixed:** same. |
| `GuiContentI.createPage` (`parentId`, no `reason`) | `create_page` (`parent_path` / page type, `reason`) | different fields | No. Different identifiers and MCP requires `reason`. |
| `GuiContentI.publishPage` | `publish_change` (change-scoped) | different model | No. GUI publishes a page; MCP publishes a change. |
| ~~`admin_undo_change` (GUI only)~~ | `admin_undo_change` (MCP + GUI) / `undo_change` (own) | snake | **Fixed:** one shared ADMIN op; GUI wired via `allowGui`. |

<!-- gui-only:begin -->
## GUI-only operations

Generated from `GUI_ONLY_OPERATIONS`. A name here is not on MCP. Ops that moved to `OPERATIONS` are in the inventory below, not in this table.

Held back, not parity gaps:

- `apply_page_ops`, `undo_page_op`, `list_page_ops`: Justified exception to ADR 0005 parity (ADR 0033): the editor's live page OT, whose drafts the block-edit ops also write.
- `finish_install_mail_connect`: Google OAuth browser callback. Start is on MCP; the signed state finishes the grant in install.db.
- `list_oidc_login_providers`, `start_oidc_sign_in`, `finish_oidc_sign_in`: Company OpenID Connect browser sign-in. A token cannot complete a person's login.

| name | level | action | undo | summary | note |
| --- | --- | --- | --- | --- | --- |
| `finish_install_mail_connect` | manage | `—` | exempt | Finish the install mailer Google sign-in. | Google OAuth browser callback. Start is on MCP; the signed state finishes the grant in install.db. |
| `list_oidc_login_providers` | read | `—` | — | Enabled company sign-in buttons. | Company OpenID Connect browser sign-in. A token cannot complete a person's login. |
| `start_oidc_sign_in` | manage | `—` | exempt | Start company sign-in. | Company OpenID Connect browser sign-in. A token cannot complete a person's login. |
| `finish_oidc_sign_in` | manage | `—` | exempt | Finish company sign-in. | Company OpenID Connect browser sign-in. A token cannot complete a person's login. |
| `apply_page_ops` | draft | `edit_sections` | draft | Apply a batch of page draft operations (OT) from the builder. | Justified exception to ADR 0005 parity (ADR 0033): the editor's live page OT, whose drafts the block-edit ops also write. |
| `undo_page_op` | draft | `edit_sections` | draft | Undo one page draft operation by id. | Justified exception to ADR 0005 parity (ADR 0033): the editor's live page OT, whose drafts the block-edit ops also write. |
| `list_page_ops` | read | `—` | — | List page draft ops since a revision. | Justified exception to ADR 0005 parity (ADR 0033): the editor's live page OT, whose drafts the block-edit ops also write. |

<!-- gui-only:end -->

## Chat-only (not MCP)

- `publish`: Publish what the chat session is working on (page, page type or brand).
- `create_draft`: Name and set up the new draft page the chat session is bound to.
- `request_upload`: Ask the person to upload a photo for a section slot.
- `crop_media`: Propose a crop of a photo for the person to approve. Intentionally chat-only. It is a builder prompt (`needsYou`): the person adjusts the rectangle. It does not store a crop. Storing one is `approve_media_crop`.

<!-- inventory:begin -->
## Tool inventory

| name | group | level | action | undo | admin op | findings |
| --- | --- | --- | --- | --- | --- | --- |
| `get_site` | content | read | `—` | — | no | — |
| `list_site_kits` | content | read | `—` | — | no | — |
| `get_site_kit` | content | read | `—` | — | no | — |
| `import_kit_media` | content | draft | `—` | snapshot | no | — |
| `apply_kit_look` | content | draft | `edit_header` | draft | no | — |
| `list_ops` | content | read | `—` | — | no | — |
| `describe_op` | content | read | `—` | — | no | — |
| `run_checks` | content | read | `—` | — | no | — |
| `preview_screenshot` | content | read | `—` | — | no | — |
| `list_pages` | content | read | `—` | — | no | — |
| `get_page` | content | read | `—` | — | no | — |
| `get_site_part` | content | read | `—` | — | no | — |
| `list_site_parts` | content | read | `—` | — | no | — |
| `get_site_part_doc` | content | read | `—` | — | no | — |
| `list_site_part_versions` | content | read | `—` | — | no | — |
| `edit_site_part` | content | draft | `edit_menu` | draft | no | — |
| `list_components` | content | read | `—` | — | no | — |
| `plugin_catalog` | content | read | `—` | — | no | — |
| `list_page_types` | content | read | `—` | — | no | — |
| `search_content` | content | read | `—` | — | no | — |
| `find_links` | content | read | `—` | — | no | — |
| `list_changes` | content | read | `—` | — | no | — |
| `get_change` | content | read | `—` | — | no | — |
| `preview_change` | content | read | `—` | — | no | — |
| `edit_text` | content | draft | `edit_text` | draft | no | — |
| `remove_link` | content | draft | `remove_link` | draft | no | — |
| `replace_link` | content | draft | `add_link` | draft | no | — |
| `insert_rich_text` | content | draft | `edit_text` | draft | no | — |
| `edit_component` | content | draft | `edit_sections` | draft | no | — |
| `set_block_css` | content | draft | `edit_css` | draft | no | — |
| `add_component` | content | draft | `edit_sections` | draft | no | — |
| `remove_component` | content | draft | `edit_sections` | draft | no | — |
| `move_component` | content | draft | `edit_sections` | draft | no | — |
| `set_page_details` | content | draft | `edit_page_details` | draft | no | — |
| `create_page` | content | draft | `create_page` | draft | no | — |
| `create_pages` | content | draft | `create_page` | draft | no | — |
| `remove_menu_item` | content | draft | `edit_menu` | draft | no | — |
| `add_menu_item` | content | draft | `edit_menu` | draft | no | — |
| `rename_menu_item` | content | draft | `edit_menu` | draft | no | — |
| `set_menu_item_tile` | content | draft | `edit_menu` | draft | no | — |
| `set_banner` | content | draft | `edit_banner` | draft | no | — |
| `set_header` | content | draft | `edit_header` | draft | no | — |
| `set_footer` | content | draft | `edit_footer` | draft | no | — |
| `list_media` | content | read | `—` | — | no | — |
| `get_media` | content | read | `—` | — | no | — |
| `import_media` | content | draft | `—` | snapshot | no | — |
| `upload_media` | content | draft | `—` | snapshot | no | — |
| `set_media_focal_point` | content | draft | `—` | snapshot | no | — |
| `get_media_import` | content | read | `—` | — | no | — |
| `set_alt_text` | content | draft | `—` | snapshot | no | — |
| `approve_media_crop` | content | draft | `—` | snapshot | no | — |
| `suggest_media_alt` | content | read | `—` | — | no | — |
| `suggest_media_alt_batch` | content | read | `—` | — | no | — |
| `start_page_brief` | content | draft | `create_page` | exempt | no | — |
| `get_page_brief` | content | read | `—` | — | no | — |
| `answer_page_brief` | content | draft | `create_page` | exempt | no | — |
| `build_page_brief` | content | draft | `create_page` | draft | no | — |
| `list_notifications` | content | read | `—` | — | no | — |
| `publish_change` | content | decide | `—` | draft | no | — |
| `publish_page` | content | decide | `edit_sections` | snapshot | no | — |
| `publish_site_part` | content | decide | `edit_menu` | snapshot | no | — |
| `get_page_version` | content | read | `—` | — | no | — |
| `checkpoint_page` | content | draft | `edit_sections` | exempt | no | — |
| `list_reviews` | content | read | `—` | — | no | — |
| `get_review` | content | read | `—` | — | no | — |
| `add_review_comment` | content | draft | `edit_sections` | exempt | no | — |
| `discard_change` | content | decide | `—` | draft | no | — |
| `undo_change` | content | decide | `undo_change` | draft | no | — |
| `preview_links_status` | content | read | `—` | — | no | — |
| `list_preview_links` | content | read | `edit_sections` | — | no | — |
| `create_preview_link` | content | draft | `edit_sections` | snapshot | no | — |
| `revoke_preview_link` | content | draft | `edit_sections` | exempt | no | — |
| `get_settings` | site_admin | read | `manage_settings` | — | yes | — |
| `update_settings` | site_admin | manage | `manage_settings` | snapshot | yes | — |
| `list_domains` | site_admin | read | `manage_settings` | — | yes | — |
| `change_domain` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `list_sites` | site_admin | read | `—` | — | yes | — |
| `create_site` | site_admin | manage | `operator` | exempt | yes | — |
| `write_secret` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `update_soul` | site_admin | manage | `manage_settings` | snapshot | yes | — |
| `get_site_voice` | site_admin | read | `—` | — | yes | — |
| `update_site_voice` | site_admin | manage | `manage_settings` | snapshot | yes | — |
| `agent_presets` | site_admin | read | `manage_settings` | — | yes | — |
| `list_agent_audit` | site_admin | read | `manage_settings` | — | yes | — |
| `list_agent_changes` | site_admin | read | `manage_settings` | — | yes | — |
| `get_agent_change` | site_admin | read | `manage_settings` | — | yes | — |
| `preview_agent_change` | site_admin | read | `manage_settings` | — | yes | — |
| `get_soul` | site_admin | read | `manage_settings` | — | yes | — |
| `list_soul_proposals` | site_admin | read | `manage_settings` | — | yes | — |
| `approve_soul_proposal` | site_admin | manage | `manage_settings` | snapshot | yes | — |
| `reject_soul_proposal` | site_admin | manage | `manage_settings` | snapshot | yes | — |
| `set_agent_alerts` | site_admin | manage | `manage_settings` | snapshot | yes | — |
| `send_test_email` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `test_ai_connection` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `start_google_mail_connect` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `disconnect_google_mail` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `disconnect_xai_login` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `list_users` | site_admin | read | `manage_users` | — | yes | — |
| `invite_user` | site_admin | manage | `manage_users` | exempt | yes | — |
| `update_user` | site_admin | manage | `manage_users` | exempt | yes | — |
| `reset_user_totp` | site_admin | manage | `manage_users` | exempt | yes | — |
| `list_tokens` | site_admin | read | `manage_tokens` | — | yes | — |
| `update_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `create_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `rotate_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `revoke_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `set_agents_paused` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `set_app_connections` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `get_brand` | design | read | `manage_brand` | — | yes | — |
| `edit_brand` | design | manage | `manage_brand` | draft | yes | — |
| `replace_brand` | design | manage | `manage_brand` | draft | yes | — |
| `publish_brand` | design | manage | `manage_brand` | snapshot | yes | — |
| `list_brand_versions` | design | read | `manage_brand` | — | yes | — |
| `get_page_type` | design | read | `manage_brand` | — | yes | — |
| `define_page_type` | design | manage | `manage_brand` | draft | yes | — |
| `update_page_type` | design | manage | `manage_brand` | draft | yes | — |
| `publish_page_type` | design | manage | `manage_brand` | snapshot | yes | — |
| `list_plugins` | plugins | read | `manage_plugins` | — | yes | — |
| `list_plugin_repository` | plugins | read | `manage_plugins` | — | yes | — |
| `scaffold_plugin` | plugins | read | `manage_plugins` | — | yes | — |
| `validate_plugin` | plugins | read | `manage_plugins` | — | yes | — |
| `install_plugin` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `install_plugin_from_repository` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `set_plugin_enabled` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `remove_plugin` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `save_plugin_settings` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `check_plugin_endpoint` | plugins | read | `manage_plugins` | — | yes | — |
| `set_plugin_css` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `set_component_style` | design | manage | `manage_brand` | snapshot | yes | — |
| `remove_plugin_data` | plugins | manage | `manage_plugins` | exempt | yes | — |
| `decide_plugin` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `list_redirects` | site_ops | read | `manage_redirects` | — | yes | — |
| `create_redirect` | site_ops | manage | `manage_redirects` | snapshot | yes | — |
| `delete_redirect` | site_ops | manage | `manage_redirects` | snapshot | yes | — |
| `list_embeds` | site_ops | read | `manage_embeds` | — | yes | — |
| `create_embed` | site_ops | manage | `manage_embeds` | snapshot | yes | — |
| `delete_page` | site_ops | manage | `manage_pages` | snapshot | yes | — |
| `restore_page_from_bin` | site_ops | manage | `manage_pages` | exempt | yes | — |
| `unpublish_page` | site_ops | manage | `manage_pages` | snapshot | yes | — |
| `list_page_versions` | site_ops | read | `manage_pages` | — | yes | — |
| `restore_page_version` | site_ops | manage | `manage_pages` | draft | yes | — |
| `delete_media` | site_ops | manage | `manage_media` | snapshot | yes | — |
| `add_site_part` | site_ops | manage | `manage_pages` | draft | yes | — |
| `list_releases` | site_ops | read | `rollback_site` | — | yes | — |
| `rebuild_site` | site_ops | manage | `rollback_site` | exempt | yes | — |
| `rollback_site` | site_ops | manage | `rollback_site` | exempt | yes | — |
| `read_audit_log` | site_admin | read | `read_audit` | — | yes | — |
| `list_memory` | site_admin | read | `manage_memory` | — | yes | — |
| `add_memory` | site_admin | manage | `manage_memory` | snapshot | yes | — |
| `delete_memory` | site_admin | manage | `manage_memory` | snapshot | yes | — |
| `list_install_sites` | site_admin | read | `operator` | — | yes | — |
| `set_site_status` | site_admin | manage | `operator` | exempt | yes | — |
| `get_system_status` | site_admin | read | `operator` | — | yes | — |
| `list_backups` | site_admin | read | `manage_backups` | — | yes | — |
| `create_backup` | site_admin | manage | `manage_backups` | exempt | yes | — |
| `create_backup_key` | site_admin | manage | `manage_backups` | exempt | yes | — |
| `get_job` | site_admin | read | `—` | — | yes | — |
| `revoke_all_preview_links` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `admin_undo_change` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `list_templates` | design | read | `manage_brand` | — | yes | — |
| `list_template_versions` | design | read | `manage_brand` | — | yes | — |
| `list_component_styles` | design | read | `manage_brand` | — | yes | — |
| `embed_screen` | site_ops | read | `manage_embeds` | — | yes | — |
| `archive_embed` | site_ops | manage | `manage_embeds` | snapshot | yes | — |
| `accept_memory` | site_admin | manage | `manage_memory` | snapshot | yes | — |
| `get_agent_alerts` | site_admin | read | `manage_settings` | — | yes | — |
| `test_agent_alerts` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `list_ai_models` | site_admin | read | `manage_settings` | — | yes | — |
| `update_backup_settings` | site_admin | manage | `manage_backups` | snapshot | yes | — |
| `install_plugin_archive` | plugins | manage | `manage_plugins` | snapshot | yes | — |
| `list_people` | site_admin | read | `manage_users` | — | yes | — |
| `get_person` | site_admin | read | `manage_users` | — | yes | — |
| `update_membership` | site_admin | manage | `manage_users` | exempt | yes | — |
| `deactivate_account` | site_admin | manage | `operator` | exempt | yes | — |
| `reactivate_account` | site_admin | manage | `operator` | exempt | yes | — |
| `list_all_tokens` | site_admin | read | `operator` | — | yes | — |
| `get_install_mail` | site_admin | read | `operator` | — | yes | — |
| `update_install_mail` | site_admin | manage | `operator` | exempt | yes | — |
| `send_install_mail_test` | site_admin | manage | `operator` | exempt | yes | — |
| `start_install_mail_connect` | site_admin | manage | `operator` | exempt | yes | — |
| `list_oidc_providers` | site_admin | read | `operator` | — | yes | — |
| `get_oidc_provider` | site_admin | read | `operator` | — | yes | — |
| `create_oidc_provider` | site_admin | manage | `operator` | exempt | yes | — |
| `update_oidc_provider` | site_admin | manage | `operator` | exempt | yes | — |
| `delete_oidc_provider` | site_admin | manage | `operator` | exempt | yes | — |
| `set_oidc_required_domains` | site_admin | manage | `operator` | exempt | yes | — |
| `test_oidc_provider` | site_admin | read | `operator` | — | yes | — |
| `schedule_page_publish` | content | decide | `edit_sections` | snapshot | no | — |
| `schedule_page_unpublish` | content | decide | `manage_pages` | snapshot | no | — |
| `cancel_page_schedule` | content | decide | `edit_sections` | snapshot | no | — |
| `list_page_schedules` | content | read | `—` | — | no | — |

<!-- inventory:end -->

<!-- counts:begin -->
## Counts

| Registry | Count |
| --- | ---: |
| OPERATIONS (MCP/REST) | 191 |
| ADMIN_OPERATIONS (subset) | 115 |
| GUI_ONLY_OPERATIONS | 7 |
| CHAT_ONLY_OPERATIONS | 4 |

<!-- counts:end -->

## Proposed follow-up PRs

1. ~~Expose `admin_undo_change` on MCP (finding 1).~~ **Done** (#171).
2. Snake_case aliases for settings/token/page-type nested MCP inputs (finding 2).
3. Preview-link schema unification (finding 5).
4. ~~MCP twins for soul proposals (finding 3, first slice).~~ **Done** (#175). ~~Media suggest/crop~~ **Done** in #176. ~~`get_media`~~ **Done:** shared read. `list_media` does not return crops or which pages use the file. ~~`update_media`~~ **Done:** the builder calls `set_alt_text` and `set_media_focal_point`. A click stores focal pixels on the GUI input so it is not rounded onto the percent grid. ~~Builder lists and settings~~ **Done:** `list_templates`, `list_template_versions`, `list_component_styles`, `plugin_catalog`, `embed_screen`, `archive_embed`, `accept_memory`, `get_agent_alerts`, `test_agent_alerts`, `list_ai_models`, `update_backup_settings` and `install_plugin_archive` are shared ops. A plugin archive is multipart in the builder and base64 on MCP.
5. ~~Domain MCP twins (`list_domains`, `change_domain`).~~ **Done** (#177). ~~`list_sites` and `create_site`~~ **Done** with person-scoped tokens (ADR 0031).
6. ~~Decide whether `tools/list` should role-filter (finding 4).~~ **Done** (#172).
7. ~~Drop dead `selfApproval` settings fields (finding 7).~~ **Done** (#173).
8. ~~`list_notifications` on MCP.~~ **Done** (#178). Own rows, no role gate. ~~Page briefs~~ **Done:** `start_page_brief`, `get_page_brief`, `answer_page_brief`, `build_page_brief` are shared ops (`page.edit`). Build undoes like `create_page` and, when a type is saved, like `define_page_type`. Start and answer are exempt.
9. ~~`agent_presets` on MCP.~~ **Done** (#179). `settings.manage` / `can()`.
10. ~~`list_agent_audit` on MCP; drop the `requireAdmin` token ban.~~ **Done** (#180). `settings.manage` / `can()` for a person and a token.
