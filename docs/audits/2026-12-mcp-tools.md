# MCP tools audit (December 2026)

**Scope:** All `110` tools in `OPERATIONS` (MCP / agent REST), plus GUI-only and chat-only registries for ADR 0005 parity.
**Method:** Registry dump from `server/services/agent/operations.ts` and `admin-operations.ts`; naming, undo class (ADR 0029), input casing, doc sections, example `safeParse`. Nested settings camelCase is noted in the inventory but not failed in the contract test (top-level MCP fields must be snake_case).
**Contract test:** `tests/api/mcp-contract.test.ts` (official `@modelcontextprotocol/sdk` client against the built server over Streamable HTTP).
**This PR does not fix the findings below** except what the contract needs to pass honestly.
**Regenerate inventory:** `npx tsx scripts/audit-mcp-tools.ts` (replaces the marked inventory section).

## Findings (ranked)

### High

1. **`admin_undo_change` is GUI-only.** ~~MCP exposes `undo_change` for a token's own published changes. An admin cannot undo another principal's change over MCP.~~ **Fixed** in PR (see CHANGELOG): shared `ADMIN_OPERATIONS` op with `settings.manage` / `can()`; GUI calls the same op.

2. **Nested camelCase in MCP input schemas.** `update_settings.patch.*`, token rule `targets.pageTemplates` / `pagePaths` / `siteParts`, and `define_page_type.rules.*` mirror stored JSON. Agents see mixed casing against the snake_case MCP rule.
   *Proposed fix:* Accept snake_case aliases on MCP (zod preprocess) while keeping stored settings camelCase, or document an explicit exception for settings-shaped patches.

3. **GUI-only manage/read tools with no MCP twin.** Soul proposals UI, page brief, media crop/alt suggest, multisite `list_sites` / `create_site`, `change_domain`, notifications, agent presets, and more. ADR 0005 parity gaps.
   *Proposed fix:* One follow-up PR per family. Start with soul proposals, media helpers, then multisite.

### Medium

4. **`tools/list` does not role-filter.** By design (listing is not a permission). `list_ops` and `load_tools` filter. Clients that only read `tools/list?tools=all` show publishers admin schemas they cannot call.
   *Proposed fix:* Filter `tools/list` with `canCallOperation` when a token is signed in, or keep as-is and teach clients to prefer `list_ops`.

5. **Preview-link GUI/Agent schema twins.** `GuiContentI.createPreviewLink` uses `subjectType` / `subjectId`; `createPreviewLinkAgent` uses `subject_type` / `subject_id`.
   *Proposed fix:* One snake_case schema plus a GUI adapter map.

6. **Chat-only `publish` / `create_draft`** sit beside MCP `publish_change` / `create_page`. Fine if docs stay surface-aware; confusing if mixed.
   *Proposed fix:* Keep chat-only. Ensure generated MCP/OpenAPI docs never list them (already true for `OPERATIONS`).

### Low

7. **`update_settings` still surfaces `workflow.selfApproval`** in schema paths though ADR 0005 removed approval. Confusing to agents if the field is ignored.
   *Proposed fix:* Drop dead settings fields from the zod input in a settings cleanup PR.

8. **Error usefulness is generally good** (`code`, `message`, `recovery`, `next` via `structuredError`). The contract asserts the forbidden shape once.
   *Proposed fix:* Extend the contract to sample manage validation errors for `recovery`.

## GUI vs MCP schema twins

| GUI schema | MCP twin | Casing | Could one schema serve both? |
| --- | --- | --- | --- |
| `GuiContentI.createPreviewLink` (`subjectType`, `subjectId`) | `createPreviewLinkAgent` (`subject_type`, `subject_id`) | camel vs snake | Yes. Prefer one snake_case source and map in the GUI adapter. |
| `GuiContentI.listPreviewLinks` | `listPreviewLinksAgent` | same | same |
| `GuiContentI.createPage` (`parentId`, no `reason`) | `create_page` (`parent_path` / page type, `reason`) | different fields | No. Different identifiers and MCP requires `reason`. |
| `GuiContentI.publishPage` | `publish_change` (change-scoped) | different model | No. GUI publishes a page; MCP publishes a change. |
| ~~`admin_undo_change` (GUI only)~~ | `admin_undo_change` (MCP + GUI) / `undo_change` (own) | snake | **Fixed:** one shared ADMIN op; GUI wired via `allowGui`. |

## GUI-only operations (parity gaps)

| GUI-only name | MCP equivalent | Summary |
| --- | --- | --- |
| `get_soul` | none | Read the AI personality from the builder. |
| `list_soul_proposals` | none | List AI personality proposals. |
| `approve_soul_proposal` | none | Approve an AI personality proposal. |
| `reject_soul_proposal` | none | Reject an AI personality proposal. |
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
| `list_domains` | none | List site domains. |
| `change_domain` | none | Change a site domain. |
| `list_sites` | none | List sites the person can switch to. |
| `create_site` | none | Provision a new site (operators). |
| `get_media` | none | Read one media item for the builder. |
| `update_media` | none | Patch media alt, decorative, or focal point. |
| `approve_media_crop` | none | Approve a crop rectangle on media. |
| `suggest_media_alt` | none | Suggest alt text for one media item. |
| `suggest_media_alt_batch` | none | Suggest alt text for several media items. |
| `install_plugin_archive` | none | Install a plugin from a multipart archive. |
| `list_notifications` | none | List notifications for the signed-in person. |
| `list_agent_audit` | none | List agent audit events for admins. |
| `agent_presets` | none | List agent rule presets for Settings. |
| `start_page_brief` | none | Start a new-page interview with the assistant. |
| `get_page_brief` | none | Read a page brief. |
| `answer_page_brief` | none | Answer a page-brief question. |
| `build_page_brief` | none | Build a draft page from a confirmed brief. |
| `apply_page_ops` | none | Apply a batch of page draft operations (OT) from the builder. |
| `undo_page_op` | none | Undo one page draft operation by id. |
| `list_page_ops` | none | List page draft ops since a revision. |

## Chat-only (not MCP)

- `publish`: Publish what the chat session is working on (page, page type or brand).
- `create_draft`: Name and set up the new draft page the chat session is bound to.
- `request_upload`: Ask the person to upload a photo for a section slot.
- `crop_media`: Propose a crop of a photo for the person to approve.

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
| `publish_change` | content | decide | `—` | draft | no | — |
| `discard_change` | content | decide | `—` | draft | no | — |
| `undo_change` | content | decide | `undo_change` | draft | no | — |
| `preview_links_status` | content | read | `—` | — | no | — |
| `list_preview_links` | content | read | `edit_sections` | — | no | — |
| `create_preview_link` | content | draft | `edit_sections` | snapshot | no | — |
| `revoke_preview_link` | content | draft | `edit_sections` | exempt | no | — |
| `get_settings` | site_admin | read | `manage_settings` | — | yes | — |
| `update_settings` | site_admin | manage | `manage_settings` | snapshot | yes | nested camelCase (28): e.g. patch.primaryDomain, patch.titlePattern, patch.workflow.selfApproval |
| `write_secret` | site_admin | manage | `manage_settings` | exempt | yes | — |
| `update_soul` | site_admin | manage | `manage_settings` | snapshot | yes | — |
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
| `update_token` | site_admin | manage | `manage_tokens` | snapshot | yes | nested camelCase (15): e.g. rules[].targets.pageTemplates, rules[].targets.pagePaths, rules[].targets.siteParts |
| `create_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `rotate_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `revoke_token` | site_admin | manage | `manage_tokens` | exempt | yes | — |
| `set_agents_paused` | site_admin | manage | `manage_tokens` | snapshot | yes | — |
| `get_brand` | design | read | `manage_brand` | — | yes | — |
| `edit_brand` | design | manage | `manage_brand` | draft | yes | — |
| `publish_brand` | design | manage | `manage_brand` | snapshot | yes | — |
| `list_brand_versions` | design | read | `manage_brand` | — | yes | — |
| `get_page_type` | design | read | `manage_brand` | — | yes | — |
| `define_page_type` | design | manage | `manage_brand` | draft | yes | nested camelCase (4): e.g. rules.schemaVersion, rules.allowedBlocks, rules.requiredBlocks |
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
| OPERATIONS (MCP/REST) | 110 |
| ADMIN_OPERATIONS (subset) | 63 |
| GUI_ONLY_OPERATIONS | 56 |
| CHAT_ONLY_OPERATIONS | 4 |

## Proposed follow-up PRs

1. ~~Expose `admin_undo_change` on MCP (finding 1).~~ **Done** (PR pending number).
2. Snake_case aliases for settings/token/page-type nested MCP inputs (finding 2).
3. Preview-link schema unification (finding 5).
4. MCP twins for soul proposals and media suggest/crop (finding 3, first slice).
5. Multisite and domain MCP twins (finding 3, second slice).
6. Decide whether `tools/list` should role-filter (finding 4).
7. Drop dead `selfApproval` settings fields (finding 7).
