# MCP tools audit (December 2026)

**Scope:** All `128` tools in `OPERATIONS` (MCP / agent REST), plus GUI-only and chat-only registries for ADR 0005 parity.
**Method:** Registry dump from `server/services/agent/operations.ts` and `admin-operations.ts`; naming, undo class (ADR 0029), input casing, doc sections, example `safeParse`. Nested MCP input property names must be snake_case (contract asserts all `properties` keys).
**Contract test:** `tests/api/mcp-contract.test.ts` (official `@modelcontextprotocol/sdk` client against the built server over Streamable HTTP).
**Regenerate inventory:** `npx tsx scripts/audit-mcp-tools.ts` (replaces the marked inventory section).

## Findings (ranked)

### High

1. **`admin_undo_change` is GUI-only.** ~~MCP exposes `undo_change` for a token's own published changes. An admin cannot undo another principal's change over MCP.~~ **Fixed** in #171: shared `ADMIN_OPERATIONS` op with `settings.manage` / `can()`; GUI calls the same op.

2. **Nested camelCase in MCP input schemas.** ~~`update_settings.patch.*`, token rule targets, and `define_page_type.rules.*` mirrored stored JSON.~~ **Fixed** in #174: `mcpSnakeSchema` maps snake_case MCP inputs to camelCase storage; contract asserts nested property names.

3. **GUI-only manage/read tools with no MCP twin.** ~~Soul proposals UI~~ **Fixed** in #175. ~~Media crop and alt suggest~~ **Fixed** in #176 (`approve_media_crop`, `suggest_media_alt`, `suggest_media_alt_batch`, `media.upload` / `can()`). ~~Site domains~~ **Fixed** in #177: `list_domains` and `change_domain` are `ADMIN_OPERATIONS` (`settings.manage` / `can()`). ~~Sites~~ **Fixed** with person-scoped tokens (ADR 0031): `list_sites` is an ADMIN read with the default gate (every signed-in token passes it), returning the person's switcher list, and `create_site` is an ADMIN op with action `operator` (operators only, as in the builder). ~~Notifications~~ **Fixed** in #178: `list_notifications` is an OPERATIONS read with no role gate (the person's own rows). ~~Agent presets~~ **Fixed** in #179: `agent_presets` is an ADMIN read (`settings.manage` / `can()`). ~~Agent audit~~ **Fixed** in #180: `list_agent_audit` is an ADMIN read (`settings.manage` / `can()`), and the `requireAdmin` token ban on the change list, change read and change preview is gone (those stay builder screens, gated by `can()` alone). ~~Page briefs~~ **Fixed:** `start_page_brief`, `get_page_brief`, `answer_page_brief` and `build_page_brief` are OPERATIONS (`page.edit` / `can()`). Start and answer are exempt (a billable interview, nothing published). Build composes `create_page` (draft undo) and, when a type is saved, `define_page_type` (draft until `publish_page_type`). Still open: `get_media` / `update_media`. ADR 0005 parity gaps.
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

## GUI-only operations (parity gaps)

| GUI-only name | MCP equivalent | Summary |
| --- | --- | --- |
| ~~`get_soul`~~ | `get_soul` on MCP | **Fixed** in #175: ADMIN_OPERATIONS, `settings.manage`. |
| ~~`list_soul_proposals`~~ | `list_soul_proposals` on MCP | **Fixed** in #175. |
| ~~`approve_soul_proposal`~~ | `approve_soul_proposal` on MCP | **Fixed** in #175: snapshot undo. |
| ~~`reject_soul_proposal`~~ | `reject_soul_proposal` on MCP | **Fixed** in #175: snapshot undo. |
| `get_agent_alerts` | none | Read agent alert settings. |
| `test_agent_alerts` | none | Queue a test agent alert. |
| `list_ai_models` | none | List AI models for Settings. |
| `reset_user_totp` | none | Reset a user's two-factor sign-in. |
| `list_user_tokens` | none | List one person's agent tokens. |
| `issue_user_token` | none | Issue an agent token for a person. |
| `list_templates` | none | List page types for the builder. |
| `list_template_versions` | none | List saved versions of a page type. |
| `list_component_styles` | none | List section types with site CSS and defaults. |
| `plugin_catalog` | none | Section picker catalog for signed-in builders. |
| `embed_screen` | none | Forms screen: embeds plus allowed providers. |
| `archive_embed` | none | Archive an embed. |
| `accept_memory` | none | Accept a proposed memory note. |
| `create_backup_key` | none | Create or replace the backup encryption key. |
| `update_backup_settings` | none | Update backup folder and encryption settings. |
| `publish_page` | none | Publish a page from the builder. |
| `checkpoint_page` | none | Save a named page checkpoint. |
| `get_page_version` | none | Read one sealed page version. |
| `list_agent_changes` | none | List all agent changes for admins. |
| `get_agent_change` | none | Read one agent change as an admin. |
| ~~`admin_undo_change`~~ | `admin_undo_change` on MCP | **Fixed:** promoted to ADMIN_OPERATIONS. |
| `restore_page_from_bin` | none | Restore a page from the bin by undoing its delete. |
| `preview_agent_change` | none | Preview an agent change for admins. |
| `list_reviews` | none | List reviews visible to this person. |
| `get_review` | none | Read one review. |
| `add_review_comment` | none | Add a comment on a review. |
| `review_approve_removed` | none | Stub: approvals were removed. |
| `review_send_back_removed` | none | Stub: send-back was removed. |
| `list_site_parts` | none | List site parts for the builder. |
| `get_site_part_doc` | none | Read one site part document by id. |
| `edit_site_part` | none | Replace a site part draft document. |
| `publish_site_part` | none | Publish a site part from the builder. |
| `list_site_part_versions` | none | List versions of a site part. |
| ~~`list_domains`~~ | `list_domains` on MCP | **Fixed** in #177: ADMIN_OPERATIONS, `settings.manage`. |
| ~~`change_domain`~~ | `change_domain` on MCP | **Fixed** in #177: ADMIN_OPERATIONS, `settings.manage`. Exempt undo (DNS / edge). |
| `list_sites` | none | List sites the person can switch to. |
| `create_site` | none | Provision a new site (operators). |
| `get_media` | none | Still open. Builder inspector (usage and crops). `list_media` is the MCP read. |
| `update_media` | none | Still open. Same alt and focal writes as `set_alt_text` and `set_media_focal_point`. |
| `approve_media_crop` | `approve_media_crop` | **Fixed** in #176. Shared op, `media.upload` / `can()`. Snapshot undo. |
| `suggest_media_alt` | `suggest_media_alt` | **Fixed** in #176. Shared op, `media.upload` / `can()`. Exempt (billable suggestion, nothing stored). |
| `suggest_media_alt_batch` | `suggest_media_alt_batch` | **Fixed** in #176. Shared op, `media.upload` / `can()`. Exempt. |
| `install_plugin_archive` | none | Install a plugin from a multipart archive. |
| ~~`list_notifications`~~ | `list_notifications` on MCP | **Fixed** in #178: own rows, no role gate. |
| ~~`start_page_brief`~~ | `start_page_brief` on MCP | **Fixed:** shared op, `page.edit` / `can()`. Exempt (billable interview, nothing published). |
| ~~`get_page_brief`~~ | `get_page_brief` on MCP | **Fixed:** shared read, `page.edit` / `can()` (same gate as the builder, not `page.read`). |
| ~~`answer_page_brief`~~ | `answer_page_brief` on MCP | **Fixed:** shared op, `page.edit` / `can()`. Exempt. |
| ~~`build_page_brief`~~ | `build_page_brief` on MCP | **Fixed:** shared op, `page.edit` / `can()`. Composes `create_page` (draft undo) and `define_page_type` when a type is saved. |
| ~~`list_agent_audit`~~ | `list_agent_audit` on MCP | **Fixed** in #180: ADMIN read, `settings.manage` / `can()`. The token ban on the admin change screens is gone. |
| ~~`agent_presets`~~ | `agent_presets` on MCP | **Fixed** in #179: ADMIN read, `settings.manage` / `can()`. |
| `apply_page_ops` | none | Apply a batch of page draft operations (OT) from the builder. |
| `undo_page_op` | none | Undo one page draft operation by id. |
| `list_page_ops` | none | List page draft ops since a revision. |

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
| `list_ops` | content | read | `—` | — | no | — |
| `describe_op` | content | read | `—` | — | no | — |
| `run_checks` | content | read | `—` | — | no | — |
| `preview_screenshot` | content | read | `—` | — | no | — |
| `list_pages` | content | read | `—` | — | no | — |
| `get_page` | content | read | `—` | — | no | — |
| `get_site_part` | content | read | `—` | — | no | — |
| `list_components` | content | read | `—` | — | no | — |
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
| `import_media` | content | draft | `—` | exempt | no | — |
| `upload_media` | content | draft | `—` | snapshot | no | — |
| `set_media_focal_point` | content | draft | `—` | snapshot | no | — |
| `get_media_import` | content | read | `—` | — | no | — |
| `set_alt_text` | content | draft | `—` | snapshot | no | — |
| `approve_media_crop` | content | draft | `—` | snapshot | no | — |
| `suggest_media_alt` | content | draft | `—` | exempt | no | — |
| `suggest_media_alt_batch` | content | draft | `—` | exempt | no | — |
| `start_page_brief` | content | draft | `create_page` | exempt | no | — |
| `get_page_brief` | content | read | `—` | — | no | — |
| `answer_page_brief` | content | draft | `create_page` | exempt | no | — |
| `build_page_brief` | content | draft | `create_page` | draft | no | — |
| `list_notifications` | content | read | `—` | — | no | — |
| `publish_change` | content | decide | `—` | draft | no | — |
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
| `agent_presets` | site_admin | read | `manage_settings` | — | yes | — |
| `list_agent_audit` | site_admin | read | `manage_settings` | — | yes | — |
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
| `invite_user` | site_admin | manage | `manage_users` | snapshot | yes | — |
| `update_user` | site_admin | manage | `manage_users` | snapshot | yes | — |
| `list_tokens` | site_admin | read | `manage_tokens` | — | yes | — |
| `update_token` | site_admin | manage | `manage_tokens` | snapshot | yes | — |
| `create_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `rotate_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `revoke_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `set_agents_paused` | site_admin | manage | `manage_tokens` | snapshot | yes | — |
| `get_brand` | design | read | `manage_brand` | — | yes | — |
| `edit_brand` | design | manage | `manage_brand` | draft | yes | — |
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
| `unpublish_page` | site_ops | manage | `manage_pages` | snapshot | yes | — |
| `list_page_versions` | site_ops | read | `manage_pages` | — | yes | — |
| `restore_page_version` | site_ops | manage | `manage_pages` | draft | yes | — |
| `delete_media` | site_ops | manage | `manage_media` | snapshot | yes | — |
| `add_site_part` | site_ops | manage | `manage_pages` | draft | yes | — |
| `list_releases` | site_ops | read | `rollback_site` | — | yes | — |
| `rollback_site` | site_ops | manage | `rollback_site` | exempt | yes | — |
| `read_audit_log` | site_admin | read | `read_audit` | — | yes | — |
| `list_memory` | site_admin | read | `manage_memory` | — | yes | — |
| `add_memory` | site_admin | manage | `manage_memory` | snapshot | yes | — |
| `delete_memory` | site_admin | manage | `manage_memory` | snapshot | yes | — |
| `get_system_status` | site_admin | read | `operator` | — | yes | — |
| `list_backups` | site_admin | read | `manage_backups` | — | yes | — |
| `create_backup` | site_admin | manage | `manage_backups` | exempt | yes | — |
| `get_job` | site_admin | read | `—` | — | yes | — |
| `revoke_all_preview_links` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `admin_undo_change` | site_admin | manage | `manage_settings` | exempt | yes | — |

<!-- inventory:end -->

## Counts

| Registry | Count |
| --- | ---: |
| OPERATIONS (MCP/REST) | 128 |
| ADMIN_OPERATIONS (subset) | 73 |
| GUI_ONLY_OPERATIONS | 38 |
| CHAT_ONLY_OPERATIONS | 4 |

## Proposed follow-up PRs

1. ~~Expose `admin_undo_change` on MCP (finding 1).~~ **Done** (#171).
2. Snake_case aliases for settings/token/page-type nested MCP inputs (finding 2).
3. Preview-link schema unification (finding 5).
4. ~~MCP twins for soul proposals (finding 3, first slice).~~ **Done** (#175). ~~Media suggest/crop~~ **Done** in #176. `get_media` and `update_media` stay GUI-only: `update_media` writes the same alt and focal fields as `set_alt_text` and `set_media_focal_point`; `get_media` is the builder inspector (usage and crops) beside `list_media`. Not this slice.
5. ~~Domain MCP twins (`list_domains`, `change_domain`).~~ **Done** (#177). ~~`list_sites` and `create_site`~~ **Done** with person-scoped tokens (ADR 0031).
6. ~~Decide whether `tools/list` should role-filter (finding 4).~~ **Done** (#172).
7. ~~Drop dead `selfApproval` settings fields (finding 7).~~ **Done** (#173).
8. ~~`list_notifications` on MCP.~~ **Done** (#178). Own rows, no role gate. ~~Page briefs~~ **Done:** `start_page_brief`, `get_page_brief`, `answer_page_brief`, `build_page_brief` are shared ops (`page.edit`). Build undoes like `create_page` and, when a type is saved, like `define_page_type`. Start and answer are exempt.
9. ~~`agent_presets` on MCP.~~ **Done** (#179). `settings.manage` / `can()`.
10. ~~`list_agent_audit` on MCP; drop the `requireAdmin` token ban.~~ **Done** (#180). `settings.manage` / `can()` for a person and a token.
