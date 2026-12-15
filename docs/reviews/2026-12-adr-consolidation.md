# ADR consolidation review

- **Date:** 15 December 2026. Second pass the same day.
- **For:** Spencer. This pull request decides nothing.
- **Base:** `main` at `3ea5082`. [ADR 0039](https://github.com/unkn0wn1/skewstone/pull/287) and [ADR 0040](https://github.com/unkn0wn1/skewstone/pull/290) were read from those pull requests. They are not on `main`.
- **Does not:** edit an old ADR, delete a page, or merge.

ADRs already written are frozen history. Current truth is [ARCHITECTURE.md](../../ARCHITECTURE.md) plus twelve live records, one per theme. Eleven of them are Proposed in this pull request. ADR 0040 stays on its own pull request and is not copied. A follow-up adds `Superseded by …` or `Retired` on each old file. It does not change the old decision text.

Number 0017 was never used. 0034 is the columns proposal on PR #270 and is not in `docs/decisions/` on this commit, so it has no row.

## Live records (12)

| ADR | Theme | Replaces |
| --- | --- | --- |
| [0041](../decisions/0041-static-output-and-publishing.md) | Static output and publishing | 0002, 0003, 0004, 0013 |
| [0042](../decisions/0042-one-core-and-ai-parity.md) | One core and AI parity | 0005 (parity), 0018, 0033, 0039 |
| [0043](../decisions/0043-access-roles-and-tokens.md) | Access, roles and tokens | 0005 (access), 0022, 0030, 0031, 0032, 0035, 0036 |
| [0044](../decisions/0044-undo-and-audit.md) | Undo and audit | 0029, 0038 |
| [0045](../decisions/0045-mail.md) | Mail | 0015 and 0037, both |
| [0046](../decisions/0046-multisite-install-and-backups.md) | Multisite, install, backups | 0007, 0021, 0028. One sentence from 0024 |
| [0047](../decisions/0047-content-model.md) | Content model | 0010, 0019 |
| [0048](../decisions/0048-plugins.md) | Plugins | 0020 |
| [0049](../decisions/0049-demo.md) | Demo | 0020 addendum, 0023 |
| [0050](../decisions/0050-liquid-glass.md) | Look and feel | 0026, 0027 |
| [0051](../decisions/0051-stack-and-dependencies.md) | Stack and dependencies | 0001, 0009, 0011, 0014 (the ban), 0016 |
| [0040](https://github.com/unkn0wn1/skewstone/pull/290) | Delivery | Stays as written. Not replaced |

## Retired (7)

No live record of their own. Useful leftovers move; the record does not stay a rule.

| ADR | Why it goes | Where the leftover goes |
| --- | --- | --- |
| 0006 | `site/` was never built. It is the marketing readme | Nowhere. Plugins shipped instead (0048). A later compiled-block idea is a new ADR and a different path |
| 0008 | Editor layout. Already built. No rule left to gate | `docs/04-gui.md` in the follow-up |
| 0012 | Where the AI panel sits. Product UI | `docs/04-gui.md`. The unused task types are an open question, not a rule |
| 0014 | The editor is ours. The only rule left is the dependency ban | 0051, and 0040's dependency check |
| 0024 | A delivery plan for one site. The cutover has not happened | One sentence in 0046: skewstone.com is still its own install |
| 0025 | An eight-stage plan. Stages 1–6 are done. 7 and 8 are unfinished work | The same sentence in 0046. Do not keep the stage list as a decision |
| 0035 notes | Design notes. Nothing was decided | One sentence in 0043: a later sign-in provider does not grant a role |

## Where the suggested clusters changed

Checked against the code. The clusters stand, with these differences.

- **Mail keeps both records.** 0037 says the transport stays the Gmail API and chooses which mailer sends. `resolveMailer` (`server/services/email.ts:54-60`) is outbox, then Gmail, then nothing. There is no install mailer. 0045 states both facts. Treating 0037 as a replacement for 0015 would drop the transport that actually runs.
- **Plugins stay their own record.** A signed manifest with no server code is not the content model. 0019's sanitiser and 0010's Zod schemas are 0047. 0020 is 0048.
- **0013 fits publishing.** Renditions are made in `uploadMedia` (`server/services/media.ts`, widths at line 26), so a publish does not wait on image work. That is output, not the block schema.
- **0016 stays a rule, inside the stack record.** The flag is off unless `SITEBUILDER_ENABLE_XAI_OAUTH=1`, and `tests/xai-oauth.test.ts:89` expects 404. Retiring it would drop a check that exists.
- **0022 folds into access.** The mechanism (separate host, pinned, off by default) and the role rule (0030) are one decision. A preview link is an access rule, not a publishing rule.
- **0024 and 0025 are retired, not merged into a live plan.** The only fact still true is that skewstone.com has not moved. 0025:83 still says tokens live in the site file. 0031 moved them to `install.db`. Keeping the plan as a live ADR would keep that stale sentence in force.
- **0011's ban is the default, not a ban.** The 7 December amendment, and `tracking.scripts` plus `choices.customCode` in `shared/settings.ts`, allow https scripts and a head snippet when the owner turns custom code on. 0051 states that. The original "no raw slot" sentence does not.
- **0039 is not a thirteenth live ADR.** Spencer decided the shape on 15 December. 0042 is the short record of it. The long design on PR #287 is the history 0042 replaces. Do not accept both.
- **Glass is one record, and it is built.** 0026 is still marked Proposed, and `app/pages/showcase.vue` plus the module at `nuxt.config.ts:11` are on `main`. 0027:6 says "Doc only", and `glass/runtime/` plus `tests/glass.test.ts` have landed.
- **Stack is a record, not only a paragraph.** The dependency ban and the xAI flag need a record a check can name. ARCHITECTURE.md points at 0051.

## Verdict counts

40 records. 32 superseded, 7 retired, 1 kept (0040).

| Verdict | Count |
| --- | ---: |
| supersede | 32 |
| retire | 7 |
| keep | 1 |

## Verdict table

**Cluster** is the live theme. **Replaced by** is the record that holds the rule after this pass. **Built** is the code on `3ea5082`.

| ADR | Title | Status today | Cluster | Replaced by | Verdict | Why | Built | Contradictions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0001 | Nuxt | Accepted | Stack | 0051 | supersede | The framework line moves into the stack record. Static HTML is not `nuxt generate` | `package.json` `nuxt` ^4.6.4 | `docs/decisions/0001-nuxt.md:18` still says `nuxt generate`. Publish uses `renderToString` (`server/services/render.ts:9`) |
| 0002 | No Varnish; Cloudflare was mandatory | Accepted | Publishing | 0041 | supersede | No Varnish stands. Cloudflare is recommended | No Varnish under `deploy/`. `tests/skewstone-nginx.test.ts` | Body still says Cloudflare is mandatory (`0002:13`). The status line is the current rule |
| 0003 | Static output, nginx | Accepted | Publishing | 0041 | supersede | Files, a release directory, a symlink | `server/services/release.ts:101` | `0003:20` points at 0004's compile step, which was not built |
| 0004 | Compile once, render changes | Accepted | Publishing | 0041 | supersede | Keep render-changed-pages and hard-links. Drop the Vite compile and the two-approver sentence | `publish.ts:37`, `linkSync` at `release.ts:340`. Bundle is hand-written (`render.ts:3-4`) | `docs/02-architecture.md:102` describes the Vite bundle as current. `0004:21` still says two approvers. `docs/open-questions.md:22` lists compile-once as settled |
| 0005 | Access is the only rule | Accepted | Parity and access | 0042, 0043 | supersede | The parity half is 0042. The role rule and rollback are 0043 and 0044 | `rollbackSite` at `publish.ts:344`. `invoke()` does not call `can()` (`operations.ts:2222-2251`; the only `can()` call in that file is at 1864) | `docs/02-architecture.md:20` and `:56`, `docs/14-api.md:11`, `docs/01-principles.md:28`, `docs/positioning.md:52` say `can()` runs inside `invoke()` |
| 0006 | `site/` layer | Accepted | Retired | — | retire | Never built. `site/` is marketing | `site/marketing/README.md` only | `docs/open-questions.md:4` and `:25`. `README.md:57` calls `site/` marketing |
| 0007 | One site per install | Superseded in part | Multisite | 0046 | supersede | One site, and Access-required, are already gone | Multisite code under `server/services/multisite/` | `docs/02-architecture.md:90` still says one site, phase 1, behind a flag |
| 0008 | Editor shape | Accepted | Product UI | `docs/04-gui.md` | retire | Layout, already built, nothing to gate | `app/components/editor/` | `0008:18` still says mobile is for approving. `:20` says "Live" not "Published" |
| 0009 | SQLite, Drizzle, jobs table | Accepted | Stack | 0051 | supersede | The storage rule. No second queue | `server/services/jobs.ts`. `better-sqlite3`, `drizzle-orm` | None in code |
| 0010 | Zod blocks, JSON rich text | Accepted | Content | 0047 | supersede | The content model | `defineBlock` in `shared/blocks/define.ts` | None found |
| 0011 | Named tracking | Accepted | Stack | 0051 | supersede | Named integrations stay. The raw slot is the default, not a ban, since the 7 Dec amendment | `shared/settings.ts` `tracking.scripts`, `choices.customCode`. `tests/consent.test.ts` | `0011:15` still sends GTM through approval. The title still says there is no raw slot |
| 0012 | AI panel placement | Accepted | Product UI | `docs/04-gui.md` | retire | Screen placement. The one-target idea is already how the panel works | GUI opens only `page_edit` (`useAssistant.ts:69`). `template` and `brand_design` are not operations (`shared/ai-tasks.ts:33-34`) | `0012:15` still says site parts go through approval |
| 0013 | Renditions at upload | Accepted | Publishing | 0041 | supersede | Upload-time renditions are part of publishing | `RENDITION_WIDTHS` at `media.ts:26`. `uploadMedia` | None found against the amendment |
| 0014 | Our own Vue editor | Accepted | Stack | 0051 | retire | The ban on Gissen, Page Composer and Puck moves. The record does not stay | Those names are not in `package.json` dependencies | None found |
| 0015 | Gmail API | Accepted | Mail | 0045 | supersede | The transport. 0037 does not replace it | `resolveMailer`, `gmailMailer` in `email.ts` | `email.ts:3-4` describes one Workspace account. 0037 wants two mailers. The code has one resolver |
| 0016 | xAI sign-in, off by default | Accepted | Stack | 0051 | supersede | The flag is still a rule. It does not need its own record | `tests/xai-oauth.test.ts:89` expects 404 when the flag is off | None found |
| 0018 | One registry, two doors | Accepted | Parity | 0042 | supersede | One registry stays. The two doors and the handler per client are what 0042 replaces | `invoke()` at `operations.ts:2222`. Doors: `/api/v1` and `server/routes/agent/v1/` | Same `can()` docs as 0005. `docs/02-architecture.md:9` still describes two product doors |
| 0019 | Custom CSS | Accepted | Content | 0047 | supersede | Sanitise, prefix, edit right follows the parent | `tests/css-sanitize.test.ts`, `tests/css-prefix.test.ts`, `shared/css/limits.ts` | `0019:16` still says `design.css` is admin only. The status line already points at 0005 |
| 0020 | Declarative plugins | Accepted | Plugins | 0048 | supersede | The extension path that shipped | `server/services/plugins/install.ts`, `tests/plugins-signature.test.ts` | Header notes (editor and up) disagree with the body's "admin installs". The notes are the current rule |
| 0020 addendum | Public demo sandboxes | Accepted | Demo | 0049 | supersede | One copy per visitor, reset of that copy, locks | `server/services/demo-mode.ts`, `tests/demo-agent.test.ts` | `0020-addendum:22` requires Access on every other production builder. 0007's amendment says Access is recommended |
| 0021 | Multisite is core | Accepted | Multisite | 0046 | supersede | The constitution. Tokens, accounts and mail already moved | `server/services/multisite/` through stage 6 | `docs/02-architecture.md:90`. `0025:83` still puts tokens in the site file |
| 0022 | Preview links | Accepted | Access | 0043 | supersede | Separate host, pinned, off by default. The role half is 0030, same record | `tests/preview-links.test.ts` | Struck D3 is labelled. No further conflict |
| 0023 | Demo agent door | Accepted | Demo | 0049 | supersede | Private host, sandbox-scoped token. Same theme as the sandbox | `tests/demo-agent.test.ts`, `tests/api/demo-agent.test.ts` | None found. This review did not inspect a live host |
| 0024 | skewstone.com stays its own install | Accepted | Delivery plan | 0046 (one sentence) | retire | A plan, not a rule. The fact that remains is one sentence | `deploy/skewstone-www/`. Stage 7 has not shipped | `0024:13` says only phase 1 is built. Stage 6 is live. Context, and another reason not to keep the file as a rule |
| 0025 | Eight-stage delivery | Accepted | Delivery plan | 0046 (one sentence) | retire | Stages 1–6 are done. The remaining work is not a decision | Stages 1–6 under `server/services/multisite/`. 7 and 8 are not | `0025:83` keeps tokens in the site file. `docs/multisite-scoping.md:3` says it was written before any code |
| 0026 | Glass on a builder page | Proposed | Glass | 0050 | supersede | The code is on `main`. Leaving it Proposed made 0040 skip it | `app/pages/showcase.vue`, module at `nuxt.config.ts:11` | 0026 says nothing here is on a live site. 0027 then added the public runtime, behind a toggle |
| 0027 | Glass per site | Accepted | Glass | 0050 | supersede | The published-site rule, already tested | `glass/runtime/attach.ts`, `loader.ts`, `tests/glass.test.ts` | `0027:6` says "Doc only. No code changes come with this record." |
| 0028 | Local backups | Accepted | Multisite | 0046 | supersede | Install-wide, checksums, optional encryption | `server/services/backup.ts`, `tests/backup.test.ts` | None found |
| 0029 | Undo site content | Accepted | Undo | 0044 | supersede | The amended promise. Access is not undoable | `tests/agent-undo-policy.test.ts` | `README.md:5` says every AI operation has "the same undo". `docs/audits/2026-12-gui-change-log.md:4` omits the access amendment |
| 0030 | Preview links follow the role | Accepted | Access | 0043 | supersede | Same record as the link mechanism | `tests/agent-preview-links-token.test.ts` | None beyond 0022's struck sentence |
| 0031 | Token belongs to a person | Accepted | Access | 0043 | supersede | `install.db`, site in the URL, narrow only | `server/db/install-migrations.ts`, `tests/multisite/person-tokens.test.ts` | 0031 §5 put credential history in the site file. 0038 moves that row to `install.db` |
| 0032 | Credentials follow the role | Accepted | Access | 0043 | supersede | No step-up. Minting stays inside the role | Credential case in `tests/api/mcp-contract.test.ts` | None found |
| 0033 | Page OT stays GUI-only | Accepted | Parity | 0042 | supersede | The one named exception | `GUI_ONLY_OPERATIONS` at `operations.ts:1987` | `tests/audit-mcp-tools.test.ts` checks the doc list, not the registry |
| 0035 | One policy path, one account | Accepted | Access | 0043 | supersede | The target. Not built. Do not mark it enforced | No `server/services/policy/`, no `authorise()`. `tests/operator-grant.test.ts` covers the flag only | `0035-pluggable-authentication-notes.md:12` and `docs/02-architecture.md:56` describe `authorise` as if it exists |
| 0035 notes | Pluggable authentication | Notes | Retired | 0043 (one sentence) | retire | Nothing was decided | Not built | The notes name `server/services/policy/`, which does not exist |
| 0036 | Token lifecycle | Accepted | Access | 0043 | supersede | 90 days, "never" only if chosen. Promotion pause is decided and not built | `decideTokenExpiry` in `token-expiry.ts`. No `owner_promoted` string in the tree | None beyond the GUI blank, which this review did not re-open |
| 0037 | Mail per site | Accepted | Mail | 0045 | supersede | Which mailbox. It does not retire Gmail | Not built. One resolver in `email.ts:54-60` | `docs/16-operations.md` and `email.ts:3` still describe a single Workspace connection |
| 0038 | Audit log | Accepted | Undo | 0044 | supersede | Append-only, one writer, no secrets. Triggers are not in the tree | `audit()` in `server/services/audit.ts`. No triggers under `server/db/` | Four raw inserts: `sign-in.ts:53`, `multisite/sites.ts:128`, `site-templates.ts:85`, `import.ts:263` |
| 0039 | One core, thin clients | Proposed (PR #287) | Parity | 0042 | supersede | The shape stands. 0042 states it in full, including the adapters, the tests, the rejected alternatives and the open questions. Do not keep both live | Not built. `invoke()` still authorises nothing (`operations.ts:2222`). `update_user` is fixed in the service (#289) | Depends on `authorise()`, which does not exist |
| 0040 | Delivery pipeline | Proposed (PR #290) | Delivery | — | keep | The twelfth live record. Gates below attach to the live set only | Five jobs in `.github/workflows/ci.yml`. No Husky, no ESLint, no `scripts/checks/` | The rights check must point at `shared/roles.ts` until `authorise()` exists |

## Docs cut

Markdown under `docs/` and `docs-site/`, not counting this review: **103 pages, 14,404 lines** before this pass. JSON is not in that count (`docs/agent-gateway-openapi.json` is generated). This pass adds 11 ADRs (456 lines) and 22 lines on the decision index. The follow-up deletes and shrinks. It does not delete a page in this pull request.

**After the follow-up: 85 pages, 9,827 lines.** That is 29 pages removed and 11 added, and 4,577 lines removed (32%). The 9,827 already includes the new ADRs (456 lines once 0042 carries 0039 in full, the confirmation rule, plugin origins, the 30-day window and the one-way secret). A third of the pages is not available: 39 historical ADR files and 15 public guide pages are 54 of the 103, and they stay. The line cut is the one that meets the target.

What goes:

- A page that restates a live ADR.
- A page that describes a removed rule (approvers, one site, `nuxt generate`, `can()` inside `invoke()`, the `site/` layer).
- Planning history, spikes, audits and the template-library plan. The plan's unsettled questions are copied into open questions, below. Its CSS-budget question is already decided (14 December: raise the caps).

What stays, one source each:

- The ADR archive, untouched, plus the 11 new records.
- `docs-site/` (the public guide).
- `docs/agent-gateway-tools.md` (4,768 lines, generated by `npm run agent-docs`). Cutting a third of every line without this file would mean deleting the tool catalogue. It stays, and it is the one copy.
- Operator how-tos that are procedures, not a second copy of an ADR.
- Short leftovers: vision, a GUI page, operations, how to run tests, kit format, release steps, the red-team notes.

| Page | Lines now | Lines after | Verdict | Why |
| --- | ---: | ---: | --- | --- |
| docs/00-vision.md | 56 | 56 | keep | Product intent. Not a rule |
| docs/01-principles.md | 56 | 0 | delete | Restates the coding standards, and says `can()` runs inside `invoke()` |
| docs/02-architecture.md | 151 | 12 | shrink | Pointer at ARCHITECTURE.md. The page is wrong on one site and on `invoke()` |
| docs/03-block-model.md | 176 | 0 | delete | 0047 is the rule. The schemas are the source |
| docs/04-gui.md | 469 | 120 | shrink | The one GUI page. Absorbs 0008, 0012, 18 and 19 |
| docs/05-image-pipeline.md | 68 | 0 | delete | 0041 |
| docs/06-setup-wizard.md | 57 | 0 | delete | Built. No rule left |
| docs/07-ai-agent.md | 116 | 0 | delete | 0042 |
| docs/08-hosting.md | 91 | 0 | delete | Merge the operator facts into 16-operations and docs-site |
| docs/09-roadmap.md | 86 | 0 | delete | Planning history |
| docs/10-essentials.md | 186 | 0 | delete | Restates the live records |
| docs/11-theming.md | 197 | 0 | delete | 0047 and 0050 |
| docs/12-ai-harness.md | 222 | 0 | delete | Planning history |
| docs/13-data-model.md | 175 | 0 | delete | The schema is the source. 0046 and 0047 name the rules |
| docs/14-api.md | 206 | 0 | delete | 0042. The page still describes `can()` inside `invoke()` |
| docs/15-security.md | 115 | 0 | delete | 0043 and 0044 |
| docs/16-operations.md | 132 | 70 | shrink | The one operations page, including the hosting steps worth keeping |
| docs/17-testing-and-budgets.md | 145 | 50 | shrink | How to run the tests. Caps live in ARCHITECTURE.md |
| docs/18-user-journeys.md | 111 | 0 | delete | Fold the still-true paths into 04-gui |
| docs/19-admin-redesign.md | 106 | 0 | delete | Fold into 04-gui |
| docs/README.md | 98 | 35 | shrink | Map. Drop the pages that go |
| docs/agent-gateway-plan.md | 7 | 0 | delete | A stub of a finished plan |
| docs/agent-gateway-red-team.md | 60 | 60 | keep | Findings, not a restatement |
| docs/agent-gateway-tools.md | 4768 | 4768 | keep | Generated catalogue. One copy |
| docs/agent-gateway.md | 357 | 0 | delete | docs-site/guide/connect-ai.md and the how-tos cover the task |
| docs/audits/2026-12-gui-change-log.md | 90 | 0 | delete | Point-in-time audit. Misses the access amendment |
| docs/audits/2026-12-mcp-tools.md | 263 | 0 | delete | Point-in-time audit. The generated tool list is the source |
| docs/decisions/0001-nuxt.md | 20 | 20 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0002-no-varnish-cloudflare-mandatory.md | 22 | 22 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0003-static-output.md | 28 | 28 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0004-incremental-publish.md | 30 | 30 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0005-rollback-and-approval.md | 163 | 163 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0006-site-layer.md | 31 | 31 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0007-single-site-install.md | 68 | 68 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0008-editor-shape.md | 26 | 26 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0009-sqlite-drizzle-and-jobs.md | 22 | 22 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0010-zod-versioned-blocks-structured-rich-text.md | 30 | 30 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0011-named-tracking-integrations.md | 42 | 42 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0012-ai-panel-screens-v1.md | 24 | 24 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0013-renditions-at-upload.md | 25 | 25 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0014-first-party-vue-editor.md | 19 | 19 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0015-gmail-workspace-mail.md | 27 | 27 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0016-xai-oauth.md | 27 | 27 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0018-agent-gateway.md | 180 | 180 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0019-custom-css.md | 56 | 56 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0020-addendum-public-demo.md | 22 | 22 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0020-plugins.md | 79 | 79 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0021-multisite.md | 368 | 368 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0022-preview-links.md | 46 | 46 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0023-demo-agent-door.md | 55 | 55 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0024-skewstone-com-own-install.md | 52 | 52 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0025-multisite-delivery-plan.md | 108 | 108 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0026-liquid-glass-preview.md | 36 | 36 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0027-liquid-glass-per-site.md | 201 | 201 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0028-local-backups.md | 25 | 25 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0029-every-write-undoable.md | 120 | 120 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0030-preview-links-role-parity.md | 22 | 22 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0031-person-scoped-tokens.md | 108 | 108 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0032-credential-actions-follow-role.md | 26 | 26 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0033-page-ot-stays-gui-only.md | 47 | 47 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0035-one-policy-path-and-one-account-per-person.md | 84 | 84 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0035-pluggable-authentication-notes.md | 85 | 85 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0036-agent-token-lifecycle.md | 35 | 35 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0037-mail-per-site.md | 49 | 49 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0038-audit-log.md | 155 | 155 | keep | Frozen history. Status line only, in the follow-up |
| docs/decisions/0041-static-output-and-publishing.md | 0 | 28 | keep | New record, this pull request |
| docs/decisions/0042-one-core-and-ai-parity.md | 0 | 190 | keep | New record. Carries 0039 in full, the confirmation rule, plugin origins, 30-day retention and the one-way secret |
| docs/decisions/0043-access-roles-and-tokens.md | 0 | 31 | keep | New record, this pull request |
| docs/decisions/0044-undo-and-audit.md | 0 | 28 | keep | New record, this pull request |
| docs/decisions/0045-mail.md | 0 | 26 | keep | New record, this pull request |
| docs/decisions/0046-multisite-install-and-backups.md | 0 | 28 | keep | New record, this pull request |
| docs/decisions/0047-content-model.md | 0 | 26 | keep | New record, this pull request |
| docs/decisions/0048-plugins.md | 0 | 24 | keep | New record, this pull request |
| docs/decisions/0049-demo.md | 0 | 24 | keep | New record, this pull request |
| docs/decisions/0050-liquid-glass.md | 0 | 22 | keep | New record, this pull request |
| docs/decisions/0051-stack-and-dependencies.md | 0 | 29 | keep | New record, this pull request |
| docs/decisions/README.md | 43 | 65 | shrink | Index gains the live table. Old rows stay as they are |
| docs/how-to/backup-and-restore.md | 38 | 38 | keep | Procedure |
| docs/how-to/connect-mcp.md | 82 | 0 | delete | docs-site/guide/connect-ai.md is the guide |
| docs/how-to/demo-mode.md | 62 | 62 | keep | Procedure. 0049 is the rule |
| docs/how-to/deploy-and-rollback.md | 61 | 61 | keep | Procedure |
| docs/how-to/multisite-go-live.md | 59 | 59 | keep | Procedure |
| docs/how-to/plugins-and-signing.md | 91 | 91 | keep | Procedure. 0048 is the rule |
| docs/how-to/preview-links.md | 38 | 0 | delete | 0043, and docs-site/guide/review-and-publish.md |
| docs/how-to/video-hero.md | 50 | 50 | keep | The only procedure for that block |
| docs/multisite-scoping.md | 183 | 0 | delete | Written before the code. 0046 is the rule |
| docs/open-questions.md | 37 | 45 | shrink | Drop settled items (site layer, compile-once). Add the plan questions below |
| docs/plans/2026-12-template-library-plan.md | 790 | 0 | delete | Merged plan. Unsettled questions move. CSS caps are already decided |
| docs/plugins.md | 112 | 0 | delete | 0048 and the signing how-to |
| docs/positioning.md | 129 | 0 | delete | Says `can()` runs inside `invoke()` |
| docs/reference/README.md | 20 | 20 | keep | Points at the generated reference |
| docs/releasing.md | 52 | 52 | keep | Release steps. 0040 is the rule |
| docs/research/charity-blocks-2026-11.md | 146 | 0 | delete | Research notes |
| docs/site-kits.md | 205 | 150 | shrink | Kit format only. Drop the plan narrative |
| docs/spikes/001-render-sample.md | 54 | 0 | delete | Spike |
| docs/spikes/002-editor-base.md | 45 | 0 | delete | Spike |
| docs/spikes/README.md | 8 | 0 | delete | Spike index |
| docs/tutorials/first-page-with-mcp.md | 82 | 64 | shrink | Drop steps that describe the second door as the product |
| docs/tutorials/first-site.md | 46 | 36 | shrink | Drop the Cloudflare-required step. 0041 says recommended |
| docs-site/guide/connect-ai.md | 61 | 61 | keep | Public guide |
| docs-site/guide/editing.md | 29 | 29 | keep | Public guide |
| docs-site/guide/getting-started.md | 21 | 21 | keep | Public guide |
| docs-site/guide/hosting.md | 38 | 38 | keep | Public guide |
| docs-site/guide/multisite.md | 29 | 29 | keep | Public guide |
| docs-site/guide/plugins.md | 116 | 116 | keep | Public guide |
| docs-site/guide/review-and-publish.md | 17 | 17 | keep | Public guide |
| docs-site/guide/stripe-donations.md | 37 | 37 | keep | Public guide |
| docs-site/guide/tracking-and-consent.md | 27 | 27 | keep | Public guide |
| docs-site/guide/two-factor.md | 35 | 35 | keep | Public guide |
| docs-site/guide/vps.md | 50 | 50 | keep | Public guide |
| docs-site/index.md | 21 | 21 | keep | Public guide |
| docs-site/licence.md | 13 | 13 | keep | Public guide |
| docs-site/reference/api.md | 175 | 175 | keep | Public guide. Generated summary |
| docs-site/reference/tools.md | 175 | 175 | keep | Public guide. Generated summary |

9,827 = 2,563 history + 65 index + 456 new ADRs + 844 docs-site + 4,768 tool catalogue + 1,131 of everything else. 56 + 12 + 120 + 70 + 50 + 35 + 60 + 38 + 62 + 61 + 59 + 91 + 50 + 45 + 20 + 52 + 150 + 64 + 36 = 1,131.

## ADR 0040 backlog, live records only

0040 counted 36 accepted records: **14** with a check, **18** still to write, **4** no test can hold (0001, 0008, 0012, 0024).

Recounted on the 12 live records. A check is named once, on the record that owns the rule. Retired records get no gate. 0040's own text is on PR #290 and is not edited here.

| Live ADR | Has a check today | Still to write | No test can hold it |
| --- | --- | --- | --- |
| 0041 | `tests/skewstone-nginx.test.ts` | Renditions are not made on a page read | |
| 0042 | `tests/server-no-app-imports.test.ts` (one direction) | `invoke()` authorises and is the only door. The three GUI-only names are absent from MCP | |
| 0043 | `tests/preview-links.test.ts`, `tests/multisite/person-tokens.test.ts`, `tests/agent-token-expiry.test.ts` | One rights function. Promotion pause, after the code exists | |
| 0044 | `tests/agent-undo-policy.test.ts` | Append-only triggers, and no raw audit inserts | |
| 0045 | | Install fallback, after the code exists. Do not add a check that Gmail is the only transport | |
| 0046 | `tests/backup.test.ts`, multisite tests | | Which machine hosts skewstone.com |
| 0047 | `tests/css-sanitize.test.ts`, `tests/css-prefix.test.ts` | | |
| 0048 | `tests/plugins-signature.test.ts` | Package code never runs | |
| 0049 | `tests/demo-agent.test.ts` | Reset touches only the caller | |
| 0050 | `tests/glass.test.ts` | | |
| 0051 | `tests/xai-oauth.test.ts`, `tests/consent.test.ts` | No Gissen, Puck or Page Composer. No second queue | "The repo is Nuxt" |
| 0040 | `.github/workflows/ci.yml` (five jobs) | Husky, the check scripts, the 400/80/20 caps, jscpd, staging, upgrade-only installs | Runners are GitHub-hosted |

11 of the 12 live records already have a test. Mail does not. The table's "still to write" column is nine gaps. Three facts no test can hold: which machine hosts skewstone.com, that the repo is a Nuxt app, and that CI runs on GitHub-hosted runners. The old 18 were counted per old ADR. Retired records are not in this list, and a rule is not counted twice. Do not add a gate for a Vite compile, for one site per install, or for the `site/` folder.

## Open questions

Recommendations, not decisions. The five from 0039 are stated again in [0042](../decisions/0042-one-core-and-ai-parity.md) section 8 and stay open there. This list adds the caps.

1. **Alt text.** Require alt on every client, including the builder. An explicit decorative flag allows an empty alt. The token path already requires one or the other (`server/services/agent/media.ts`). The builder upload still allows alt to be null. Recommend yes.
2. **The old doors.** 0042 says one API under `/api/v1`. Recommend one release of aliases for `/agent/v1` and for retired tool names, then delete them. Token callers keep the Access bypass they have on `/agent` today (`server/middleware/00.access.ts`).
3. **Routes with no screen.** Drop the `template` and `brand_design` task types, and the Memory and notifications routes, until a screen exists. The app starts `page_edit` only. Build the forgot-password page: the routes exist and the mail transport is settled (0045). Recommend yes.
4. **Idempotency keys.** None now. The only mention found is Turnstile. Recommend leaving them out until a caller needs them.
5. **Template library leftovers.** When the plan page is deleted, these stay product questions, not ADRs: pricing inside core; whether kits replace the Testimonials and Team plugins; Fraunces, Manrope and Space Grotesk; kit photo licensing; applying a kit to a site that already has pages; the names Haven, Ledger, Atelier and Gather. The CSS budget question in that plan is closed.
6. **File, function and complexity caps.** 400 lines, 80 lines, complexity 20, shrink-only baselines, as written in ARCHITECTURE.md. Recommend accepting them. They are Proposed until then.

## Follow-up

One pull request after this one is accepted, still docs:

- Add the status line on each old ADR. Do not edit the body.
- Apply the cut in the table above.
- When ADR 0040 is edited, point its catalogue at the twelve live records and use the table above: 11 records already have a test, nine gaps, three facts no test can hold.

Do not merge this pull request.
