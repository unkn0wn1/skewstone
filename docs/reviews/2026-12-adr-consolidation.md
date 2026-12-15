# ADR consolidation review

- **Date:** 15 December 2026
- **For:** Spencer. Verdict by verdict. This pull request decides nothing.
- **Base:** `main` at `3ea5082` (the same commit [ADR 0040](https://github.com/unkn0wn1/skewstone/pull/290) counted). [ADR 0039](https://github.com/unkn0wn1/skewstone/pull/287) and ADR 0040 were read from those pull requests. They are not on `main`.
- **Does not:** delete a page, rewrite an ADR, or merge.

ADRs stay as history. A follow-up may add a status line (`Superseded by …` or `Retired: …`). It does not change the old decision text.

Number 0017 was never used. 0034 is the columns proposal on PR #270 and is not in `docs/decisions/` on this commit, so it has no row.

## Verdict counts

40 records. 38 are files in `docs/decisions/` besides the index (the 0020 addendum and the 0035 notes each count as one). 0039 and 0040 are the other two.

| Verdict | Count | Records |
| --- | ---: | --- |
| keep | 37 | Every record below except the three named here |
| supersede | 2 | 0007 by 0021; 0018 by 0039 (the two doors and the per-client handlers only) |
| retire | 1 | 0006 |
| merge | 0 | No ADR's text should be folded into another ADR. Current truth that is still a rule is restated, in short, in [ARCHITECTURE.md](../../ARCHITECTURE.md). |

## How to read a row

- **Decides** is the rule that is still in force, or the rule the record thought it was making.
- **Built** is what the code does on this commit, with a path. "No" means the record is accepted (or proposed) and the code is not there.
- **Verdict** is a recommendation. keep = the rule stands and the file stays. supersede = a later record replaces the named part; add a status line, do not edit the body. retire = do not build it, and do not treat a future proposal as a revival of this one without saying why this one was dropped.

## Verdict table

| ADR | Title | Status today | Decides | Built | Verdict | Reason | Contradictions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0001 | Nuxt as the framework | Accepted | Nuxt (Vue, Vite, TypeScript) for the builder, the API and output | Yes. `package.json` depends on `nuxt` ^4.6.4. `nuxt.config.ts` registers the app | keep | The repository is a Nuxt app. 0040's `not enforceable` line is the right gate | `docs/decisions/0001-nuxt.md:18` still says `nuxt generate` is how static output works. Publish uses `renderToString` (`server/services/render.ts:9`) |
| 0002 | No Varnish; Cloudflare was mandatory | Accepted. Superseded in part (Cloudflare recommended) | No Varnish. nginx serves the files. Cloudflare is recommended, not required | Yes for no Varnish: nothing under `deploy/` mentions Varnish. `tests/skewstone-nginx.test.ts` asserts the shipped config. Caddy path is `docs-site/guide/vps.md` | keep | The standing half is no Varnish. The mandatory half is already marked superseded. Do not add a Cloudflare-required check | The decision body still says Cloudflare is mandatory (`docs/decisions/0002-no-varnish-cloudflare-mandatory.md:13`). The status line is the current rule |
| 0003 | Static output served by nginx | Accepted | Published sites are static files. A release is a directory and a symlink | Yes. `server/services/render.ts` writes HTML. `server/services/release.ts:101` switches the symlink | keep | Core promise. The 7 Dec amendment (embeds and a sandboxed iframe) matches the renderer | `docs/decisions/0003-static-output.md:20` points at 0004's compile-once step, which was not built (see 0004) |
| 0004 | Compile once, render changed pages | Accepted | A rare Vite compile, then each publish renders only changed pages into a hard-linked release | Half. Changed pages and hard-links: `server/services/publish.ts:37`, `linkSync` at `server/services/release.ts:340`. The Vite compile was not built: `server/services/render.ts:3-4` and `server/theme/default.ts:3` call the bundle hand-written | keep | Keep the render-changed-pages rule. Do not gate a Vite compile that does not exist. The "two approvers" sentence is dead | `docs/02-architecture.md:102` describes the Vite bundle as current. `docs/decisions/0004-incremental-publish.md:21` still says two approvers queue publishes. `docs/open-questions.md:22` lists compile-once as settled |
| 0005 | Access is the only rule; releases roll back | Accepted. Approval half superseded 2 Dec 2026 | Whoever can edit a thing can publish it. A token is that person. Site rollback resets the database to the release manifest | Yes for the rule and for rollback: `rollbackSite` at `server/services/publish.ts:344`. Roles are `shared/roles.ts`. The parity gate 0040 wants does not exist: `invoke()` does not call `can()` | keep | This is the product rule. 0039 is how to hold it, not a replacement | `docs/02-architecture.md:20` and `:56`, `docs/14-api.md:11`, `docs/01-principles.md:28` and `docs/positioning.md:52` say `can()` runs inside `invoke()`. The function (`server/services/agent/operations.ts:2222-2251`) parses and dispatches. The only `can()` call in that file is at line 1864, outside `invoke()`. Line 2083 mentions `can()` in a comment |
| 0006 | Custom code in a `site/` Nuxt layer | Accepted | Each install has `site/blocks`, `site/themes` and `site/migrations`, compiled with the app, never installed from the builder | No. `site/` contains `site/marketing/README.md` only. README calls `site/` the marketing site | retire | Never built. The path is the marketing tree. Plugins (0020) are the extension that shipped. A later need for compiled blocks is a new ADR with a different path, not a revival of this folder | `docs/open-questions.md:4` and `:25` still treat the `site/` layer as the custom-code answer. `docs/README.md` repo map in the root README (`README.md:57`) calls `site/` marketing |
| 0007 | One site per install; operator; Access required | Accepted. Superseded in part by 0021 | One site; Compose install; operator role; Cloudflare Access required in front of the builder | The one-site half is not true: stages 1–6 of 0025 are the multisite code under `server/services/multisite/`. Access is optional (`docs/decisions/0007-single-site-install.md:62` amendment). Compose install stands | supersede by 0021 | One site, the operator-cannot-edit rule, and Access-required are already replaced. Move the standing Compose note into ARCHITECTURE.md. Do not add a one-site check or an Access-required check | `docs/02-architecture.md:90` still says an install holds one site and multisite is phase 1 behind a flag. `docs/decisions/0020-addendum-public-demo.md:22` says every other production builder still requires Access |
| 0008 | Editor shape for v1 | Accepted | Left rail, canvas, right inspector, flat sections, inline text, mobile only for review and quick edits | The editor is first-party Vue (`app/components/editor/`). The layout was not re-checked screen by screen for this review | keep | A product layout. 0040's `not enforceable` is right. Do not invent a visual regression gate for it | `docs/decisions/0008-editor-shape.md:18` still says the mobile mode is for approving. Line 20 says staff-facing copy uses "Live" not "Published". Approvers are gone (0005) |
| 0009 | SQLite, Drizzle, a jobs table | Accepted | SQLite only, Drizzle, migrations on start, jobs in a table in the builder process. No Redis | Yes. `server/services/jobs.ts` (lanes, lease, backoff). `better-sqlite3` and `drizzle-orm` in `package.json` | keep | The storage rule. A Postgres port is a later ADR, not a second database now | None in code. Nothing stops a future queue beside the table; that is the 0040 backlog item, and it should stay |
| 0010 | Zod, versioned blocks, structured rich text | Accepted | Zod props, a version per block, migrations on read, rich text as JSON | Yes. `defineBlock` in `shared/blocks/define.ts` requires a Zod object | keep | Core promise. The existing block tests are the gate | None found |
| 0011 | Named tracking integrations, no raw script slot | Accepted | GA4, GTM, Plausible, Cookiebot, later Matomo, Umami, Fathom. No snippet slot. GTM is the escape hatch | The feature tests exist (`tests/consent.test.ts` is what 0040 names). A scan that forbids a raw slot does not | keep | The rule is still the product rule. The gate to add is "no raw script slot", which 0040 already describes | `docs/decisions/0011-named-tracking-integrations.md:15` says GTM changes go through approval. Approval was removed (0005) |
| 0012 | Where the AI panel appears | Accepted. Role names historical | Panel on new page and edit page; templates and brand for editors and up; nowhere else. One session, one target | The binding is built (`shared/ai-tasks.ts`). The GUI opens only `page_edit` (`app/composables/useAssistant.ts:69`). `template` and `brand_design` name tools that are not operations (`shared/ai-tasks.ts:33-34`) | keep | Keep the one-target rule. Drop the four task types nothing opens, by a status amendment, after question 3 below. 0040's `not enforceable` fits the screen list | `docs/decisions/0012-ai-panel-screens-v1.md:15` still says site parts go through approval, and the status line still mentions approvers |
| 0013 | Renditions at upload, with sharp | Accepted | sharp at upload: AVIF and WebP at fixed widths. Documents and fonts are stored files. Video cap is a setting | Yes. `uploadMedia` in `server/services/media.ts` sniffs bytes and queues renditions. The 7 Dec size caps are in that function | keep | Publishing does not wait on image work. A check that renditions are not made on read is still worth writing (0040) | None found against the amendment |
| 0014 | Our own Vue editor | Accepted | Do not depend on Gissen, Page Composer or Puck | Yes. Those names are not in `package.json` dependencies. Editor code is under `app/components/editor/` | keep | The dependency ban in 0040 is the missing line, and it is cheap | None found |
| 0015 | Gmail API for mail | Accepted | v1 transport is Gmail. A `Mailer` interface so SMTP can be added later. File outbox for development | Yes. `resolveMailer` and `gmailMailer` in `server/services/email.ts`. 0037's install fallback is a different question | keep | The transport stands. 0037 chooses which mailbox, and does not replace Gmail | `server/services/email.ts:3-4` still describes v1 as one Workspace account. 0037 wants a site mailer and an install mailer. The code has one resolver |
| 0016 | Optional Sign in with xAI | Accepted | Device code, off unless `SITEBUILDER_ENABLE_XAI_OAUTH=1`. Tokens encrypted. BYOK unchanged | Yes. `tests/xai-oauth.test.ts:89` expects 404 when the flag is off | keep | A feature flag, not a core promise. Name the test on the ADR (`Enforced by`) so it leaves the 0040 backlog | None found |
| 0018 | One operation table; a token is its owner | Accepted. Tokens and credential holds superseded in part by 0031 and 0032 | One registry feeds MCP and REST. Drafts by default. A token acts as its owner. Rules only narrow | The registry and both doors are built. `invoke()` is `server/services/agent/operations.ts:2222`. REST is `server/routes/agent/v1/`. MCP is `server/routes/agent/mcp.ts`. Handlers are still per client (`run` / `runGui` / `runChat` in that function) | supersede by 0039 | Spencer's 15 Dec shape replaces the two HTTP doors and the handler per client. Keep the file. When 0039 is accepted, the status line says superseded in part. One registry and "a token is its owner" stay, and ARCHITECTURE.md restates them | The same `invoke()` / `can()` docs as 0005. `docs/02-architecture.md:9` still describes MCP and agent REST as the primary product door beside a separate `/api/v1` |
| 0019 | Custom CSS | Accepted. Admin-only gate superseded by 0005 | Author CSS on a section and on the brand. One sanitiser. Prefix section CSS at render. The right follows edit | Yes. `tests/css-sanitize.test.ts`, `tests/css-prefix.test.ts`. Caps live in `shared/css/limits.ts` | keep | The mechanism is the rule. The admin-only sentence in the body is already marked historical | The decision body (`docs/decisions/0019-custom-css.md:16`) still says `design.css` is admin only. The status line points at the 0005 amendment |
| 0020 | Declarative plugins | Accepted | Manifest, templates, CSS, assets. No server-side package code. Official or self-installed. No marketplace | Yes. `server/services/plugins/install.ts`, `tests/plugins-signature.test.ts` | keep | The extension path that replaced 0006 | The 2 Dec notes in the header disagree with the original "admin installs" sentence. The notes are the current rule (editor and up). Do not rewrite the body |
| 0020 addendum | Public demo sandboxes | Accepted | One database copy per visitor. Reset touches only that copy. Shared public password. Locks on mail, secrets, plugins, the gateway | The demo mode and the locks are in `server/services/demo-mode.ts` and `tests/demo-agent.test.ts`. This review did not re-prove that reset ignores other visitors | keep | The sandbox model is in production use. A scan that reset touches only the caller is the 0040 backlog item, and it is worth keeping | `docs/decisions/0020-addendum-public-demo.md:22` requires Cloudflare Access on every other production builder. The 7 Dec amendment of 0007 says Access is recommended |
| 0021 | Multisite is core | Accepted (amended) | Many sites, one SQLite file each, one login, a role per site, plugins per site | Yes through stage 6. `server/services/multisite/`. `docs/decisions/0025-multisite-delivery-plan.md:48` records the internal install on stage 6 | keep | The constitution. 0031, 0035, 0036 and 0037 already name the parts they replace. Do not open 0021 to edit those | `docs/02-architecture.md:90` (one site, phase 1, behind a flag). Stage 7 of 0025 still says tokens live in the site file (`docs/decisions/0025-multisite-delivery-plan.md:83`); 0031 moved them to `install.db` |
| 0022 | Preview links | Accepted. D3 superseded by 0030 | Read-only draft links on a separate host, pinned, off by default. Role decides who may share | Yes. `tests/preview-links.test.ts`. D3 (people only) is struck in the ADR itself | keep | D1, D2, D4 and D5 stand. Put `Enforced by: tests/preview-links.test.ts` on the standing decisions so the ADR leaves the backlog | The struck D3 sentence is labelled. No further doc conflict found |
| 0023 | Private agent door on the public demo | Accepted | In demo mode the gateway answers only on a configured host, and a token names its sandbox | Yes as a code path. `tests/demo-agent.test.ts`, `tests/api/demo-agent.test.ts` | keep | Operational rule for the public demo. Not a product rule for every install | None found in docs. This review did not inspect a live host |
| 0024 | skewstone.com is its own install until multisite can hold it | Accepted | A second Compose project on the same host until stage 7 | The deploy tree is `deploy/skewstone-www/`. Stage 7 has not shipped (0025) | keep | Still true. Retires itself when stage 7 cuts over. 0040's `not enforceable` is right: a test cannot see which machine hosts the site | `docs/decisions/0024-skewstone-com-own-install.md:13` says only phase 1 is built. That sentence is the context from 3 Dec, and it is no longer true (stage 6 is live). Leave it; it is context, not the decision |
| 0025 | Eight-stage multisite delivery | Accepted | Order of work. Stages 1–6 then import skewstone.com (7) then domains (8) | Stages 1–6 are in `server/services/multisite/` and `tests/multisite/`. Stages 7 and 8 are not done. The import script is named in the ADR and was not re-run here | keep | The order is still the plan for the two remaining stages. The order itself is `not enforceable`. The stage tests that exist stay | `docs/decisions/0025-multisite-delivery-plan.md:83` keeps agent tokens in the site file. 0031 superseded that. `docs/multisite-scoping.md:3` says it is the plan and also says it was written before any code |
| 0026 | Liquid glass on a builder preview page | Proposed | Vendor the Vue packages. One showcase page. Not on published sites | Yes, and still marked Proposed. `app/pages/showcase.vue`, `vendor/liquid-glass/`, the module in `nuxt.config.ts:11` | keep | Accept it. The code is on `main`. Leaving it Proposed means 0040 skips it, which is harmless, but the record should say Accepted so nobody removes the showcase as "never decided" | The ADR says nothing here is on a live site (`docs/decisions/0026-liquid-glass-preview.md:3`). 0027 then put glass on published pages, behind a toggle. Both can stand: 0026 is the builder page, 0027 is the public runtime |
| 0027 | Liquid glass per site on published HTML | Accepted (amended 6 Dec) | A per-site toggle, `data-glass` hooks, one injected script. Off means byte-identical HTML | Yes. `glass/runtime/attach.ts`, `glass/runtime/loader.ts`, `tests/glass.test.ts` | keep | The published-site rule. Already has tests | `docs/decisions/0027-liquid-glass-per-site.md:6` says "Doc only. No code changes come with this record." The code has since landed. The body is still the rule |
| 0028 | Install-wide local backups | Accepted | One run copies `install.db` and every site. Optional separate encryption key. Restore is an offline command | Yes. `server/services/backup.ts`, `tests/backup.test.ts` | keep | The backup rule | None found |
| 0029 | Undo site content; audit access changes | Accepted (amended 15 Dec) | Every mutating op declares undo. Site content is undoable. Access settings are exempt and audited | The declaration rule is tested (`tests/agent-undo-policy.test.ts`). Kit apply still writes without `invoke()` (called out in the 0039 review; `server/services/kits/apply.ts` imports services directly) | keep | The amended promise is the one to gate. Do not restore "every write is undoable" | `README.md:5` says every AI operation has "the same undo", which a reader can take as access changes too. `docs/audits/2026-12-gui-change-log.md:4` states the declaration rule and not the access amendment. The title of 0029 still says every write |
| 0030 | Preview links follow the role | Accepted | Create, list and revoke are ordinary ops. No rejection by principal kind | The token path is tested (`tests/agent-preview-links-token.test.ts`). A scan that no handler rejects a principal kind does not exist | keep | Small, and it is the current D3. Do not merge it away | None beyond 0022's struck sentence, which already points here |
| 0031 | A token belongs to a person | Accepted | `agent_tokens` in `install.db`. A call is for the site in the URL. Narrowing only | Yes. `server/db/install-migrations.ts` creates the table. `tests/multisite/person-tokens.test.ts` | keep | The token model 0018 and 0021 now point at | `docs/decisions/0031-person-scoped-tokens.md` §5 (cited by 0038) put credential history in the site file. 0038 moves that row to `install.db`. The 0038 status is the later rule |
| 0032 | Credential actions follow the role | Accepted | Reset two-factor, mint for someone else, and the backup key use the role. No step-up | The operations exist. `tests/api/mcp-contract.test.ts` has a credential case (0040). A scan of every credential op does not | keep | Closes the old GUI-only hold. The step-up stays deferred, on purpose | None found |
| 0033 | Page OT stays GUI-only | Accepted | `apply_page_ops`, `undo_page_op`, `list_page_ops` are the editor transport. The AI uses the block ops, which call the same `applyPageOps` | Yes. `GUI_ONLY_OPERATIONS` at `server/services/agent/operations.ts:1987`. `tests/audit-mcp-tools.test.ts` checks the doc lists them. It does not fail if they are also registered for MCP | keep | Deliberate exception to 0005. The real gate is "these three names are not in the MCP registry", which is still to write | None found. The audit test checks the generated doc, not the registry gate |
| 0035 | One policy path; one account per person | Accepted | `resolvePrincipal` and `authorise` are the only decision. One identity. Sign-in is install-level. The browser shows `capabilities` | No. There is no `server/services/policy/` directory and no `authorise` function. Rights are `can()` in services and handlers. `tests/operator-grant.test.ts` covers the operator flag only | keep | The target. It is not built. Do not mark it enforced. The 0040 rights ratchet is the first check, and it is a baseline of today's call sites | `docs/decisions/0035-pluggable-authentication-notes.md:12` describes `authorise` as if it exists. `docs/02-architecture.md:56` describes the same fiction for `invoke()` |
| 0035 notes | Pluggable authentication | Design notes. Nothing is decided | How OIDC or SAML could plug in later. The provider does not grant a role | Not built, and not decided | keep | Notes, not a rule. 0040 already skips this file. Do not promote it to an ADR by adding a gate | The notes name `server/services/policy/`, which does not exist (see 0035) |
| 0036 | Token lifecycle | Accepted | 90-day default, "never" only if chosen, one-click revoke, pause other people's tokens when the owner becomes an operator | Expiry is built: `decideTokenExpiry` in `server/services/agent/token-expiry.ts`, `tests/agent-token-expiry.test.ts`. The promotion pause is not: no `owner_promoted` string in the tree | keep | Expiry is the part to name on the ADR today. Promotion pause stays a backlog item until the code exists | The ADR says the GUI blank used to mean never and that the GUI is changed. This review did not re-open `TokenForm.vue`. Core expiry is the one function both doors call |
| 0037 | Mail per site, install fallback | Accepted | A site uses its own mailer, else the install mailer, with the from-address rule Spencer set | No. `resolveMailer` (`server/services/email.ts:54-60`) is outbox, else Gmail, else nothing. No install mailer | keep | The decision stands. Do not write `Enforced by` until the fallback exists | `docs/16-operations.md` and `server/services/email.ts:3` still describe a single Workspace connection |
| 0038 | Audit log is append-only | Accepted | Fixed fields, one writer, triggers that refuse update and delete, retention is the only delete | No. `audit()` exists (`server/services/audit.ts`). The triggers are not in `server/db/`. The tests named in the ADR are not in the tree. The unreleased changelog says the running app is unchanged | keep | The safety net for 0029's access list. Gate it when the field and the triggers land, not before | Four raw inserts bypass `audit()`: `server/services/sign-in.ts:53`, `server/services/multisite/sites.ts:128`, `server/services/multisite/site-templates.ts:85`, `server/services/multisite/import.ts:263` |
| 0039 | One core, thin clients | Proposed (PR #287). Shape decided 15 Dec | One `invoke()`, one schema, one REST API, MCP in process | Not built. The review on that PR measured the gap. This review re-checked `invoke()` and the missing policy module | keep | Accept the record. It is the target the coding standards and the parity promise point at. Do not start 0040's per-ADR gates for rules 0039 replaces | Depends on 0035's `authorise()`, which does not exist. The open questions are answered below as recommendations |
| 0040 | Delivery pipeline | Proposed (PR #290). Shape decided 15 Dec | CI is the gate, Husky as well, each accepted ADR names its check, staging is empty, content installs are upgraded | Not built. No `scripts/checks/`, no Husky, no ESLint config. The five GitHub jobs in `.github/workflows/ci.yml` are what runs | keep | Accept it, with the backlog cut in the section below. Do not add checks for 0006, for a Vite compile, or for one site per install | The catalogue's rights check assumes a policy home. Today that home is `shared/roles.ts`, as 0040 already says. Do not point the check at `authorise()` until 0035 builds it |

## Docs cut

Markdown under `docs/` and `docs-site/` on this commit, not counting this review: **103 pages, 14,404 lines.** JSON is not in that count (`docs/agent-gateway-openapi.json` is 17,190 lines and is generated; `docs-site/package.json` and the lockfile stay). The decision index plus the 38 records are 39 pages and 2,606 lines. `docs/agent-gateway-tools.md` is 4,768 lines and is generated. Those blocks are not cut.

After the follow-up below: **99 pages, about 13,740 lines.** Four pages go (three deleted, one merged). The line drop is about 670. Sentence-only rewrites are counted as the same length. The stub, the roadmap and the lines that move into `04-gui.md` are estimates: 02 becomes about 12 lines (151 now), the roadmap about 30 (86 now), open questions about 24 (37 now), 14-api loses about 6, the docs index about 10, and about 40 lines of 19-admin-redesign move into 04-gui. 14,404 − 376 − 66 − 139 − 56 − 13 − 6 − 10 = 13,738.

| Page | Lines | Verdict | Why |
| --- | ---: | --- | --- |
| docs/00-vision.md | 56 | keep | Direction. The "not in core" list matches 0020 |
| docs/01-principles.md | 56 | rewrite | Line 28 says `can()` runs inside `invoke()`. It does not (`operations.ts:2222`) |
| docs/02-architecture.md | 151 | merge into ARCHITECTURE.md | Wrong on one site (`:90`), on `can()` inside `invoke()` (`:20`, `:56`), and on a Vite bundle (`:102`). Leave a stub of about 12 lines so links work |
| docs/03-block-model.md | 176 | keep | Block reference. Not a second decision |
| docs/04-gui.md | 469 | keep | GUI spec. Absorbs 19-admin-redesign (about 40 lines of principles that are not already here) |
| docs/05-image-pipeline.md | 68 | keep | Matches 0013 |
| docs/06-setup-wizard.md | 57 | keep | Setup reference |
| docs/07-ai-agent.md | 116 | keep | Assistant behaviour. Does not send people to a Memory screen |
| docs/08-hosting.md | 91 | keep | Cloudflare recommended, Caddy allowed. Matches the 0002 status line |
| docs/09-roadmap.md | 86 | rewrite | The Dec 2026 note at line 5 is the only current part. Shrink to about 30 lines of pointers. The phase week-counts are history |
| docs/10-essentials.md | 186 | delete | A priority spreadsheet marked "to discuss". Decided items live in ADRs. Undecided ones live in open-questions |
| docs/11-theming.md | 197 | keep | Theme reference |
| docs/12-ai-harness.md | 222 | keep | How the assistant is bounded |
| docs/13-data-model.md | 175 | keep | The approver mention at line 49 is migration history (`approver` became `admin`), which is accurate |
| docs/14-api.md | 206 | rewrite | Line 11 says `can()` runs inside `invoke()`. Fix that sentence. Becomes one REST reference when 0039 merges the doors. Do not merge it in this cut |
| docs/15-security.md | 115 | keep | Security explanation |
| docs/16-operations.md | 132 | keep | Install and jobs. Line 34 still describes one Workspace connection. Fix that sentence when 0037 is built, not before |
| docs/17-testing-and-budgets.md | 145 | keep | Budgets. CSS caps stay as Spencer set them on 14 Dec |
| docs/18-user-journeys.md | 111 | keep | Journeys |
| docs/19-admin-redesign.md | 106 | merge into docs/04-gui.md | It says it updates 04-gui. One GUI document |
| docs/README.md | 98 | rewrite | Point at ARCHITECTURE.md. The undo bullet (line 84) is already the amended rule |
| docs/agent-gateway.md | 357 | keep | The reference for tokens, rules and limits |
| docs/agent-gateway-plan.md | 7 | delete | Already marked superseded. The README links the reference |
| docs/agent-gateway-red-team.md | 60 | keep | Each case names a test |
| docs/agent-gateway-tools.md | 4768 | keep | Generated. Do not edit by hand |
| docs/audits/2026-12-gui-change-log.md | 90 | keep | Point-in-time audit. Line 4 states the declaration rule and skips the access amendment; a one-line note is enough, in the rewrite pass |
| docs/audits/2026-12-mcp-tools.md | 263 | keep | Point-in-time inventory |
| docs/how-to/backup-and-restore.md | 38 | keep | Task doc for 0028 |
| docs/how-to/connect-mcp.md | 82 | keep | Task doc |
| docs/how-to/demo-mode.md | 62 | keep | Task doc for the addendum and 0023 |
| docs/how-to/deploy-and-rollback.md | 61 | keep | Task doc. 0040 will extend it when the upgrade script exists |
| docs/how-to/multisite-go-live.md | 59 | keep | Task doc for stage 6 |
| docs/how-to/plugins-and-signing.md | 91 | keep | Task doc for 0020 |
| docs/how-to/preview-links.md | 38 | keep | Task doc for 0022 |
| docs/how-to/video-hero.md | 50 | keep | Task doc |
| docs/multisite-scoping.md | 183 | delete | Written before any code (`:3`). Progress lives in 0025. The module list is not a second plan |
| docs/open-questions.md | 37 | rewrite | Drop answered lines that are now false: private repo (`:18`, `:20`), the `site/` layer (`:4`, `:25`), compile-once as if the Vite step exists (`:22`). Keep questions 1–3 and 5–7 |
| docs/plugins.md | 112 | keep | Plugin reference |
| docs/positioning.md | 129 | rewrite | Line 52 says the same `can()` runs inside `invoke()`. The undo paragraph (line 16) is already the amended rule |
| docs/reference/README.md | 20 | keep | Index |
| docs/releasing.md | 52 | keep | Release steps. 0040 adds the no-bypass rule when that PR lands |
| docs/research/charity-blocks-2026-11.md | 146 | keep | Background. Not a rule |
| docs/site-kits.md | 205 | keep | Kit format. 0040 quotes its limits and does not change them |
| docs/spikes/README.md | 8 | rewrite | The 001 row says the production publisher is still milestone 2. It is `server/services/render.ts` |
| docs/spikes/001-render-sample.md | 54 | keep | Spike write-up. It correctly calls itself a prototype |
| docs/spikes/002-editor-base.md | 45 | keep | Spike that led to 0014 |
| docs/tutorials/first-page-with-mcp.md | 82 | keep | Tutorial |
| docs/tutorials/first-site.md | 46 | rewrite | Line 3 says you need a domain on Cloudflare. Caddy is a supported path (0002) |
| docs/plans/2026-12-template-library-plan.md | 790 | keep | Plan of record. Merged. Not an ADR |
| docs/decisions/README.md | 43 | keep | Index. Follow-up adds 0039, 0040 and the new status words. This PR does not |
| docs/decisions/0001 through 0038, both 0020 files, both 0035 files | 2563 | keep | One row for 38 files. History. Bodies stay. Status lines are the follow-up |
| docs-site/index.md | 21 | keep | Public docs home |
| docs-site/licence.md | 13 | keep | Licence |
| docs-site/guide/connect-ai.md | 61 | keep | User guide |
| docs-site/guide/editing.md | 29 | keep | User guide |
| docs-site/guide/getting-started.md | 21 | keep | Does not require Cloudflare |
| docs-site/guide/hosting.md | 38 | keep | User guide |
| docs-site/guide/multisite.md | 29 | keep | User guide |
| docs-site/guide/plugins.md | 116 | keep | User guide |
| docs-site/guide/review-and-publish.md | 17 | keep | States the amended undo rule (line 9) |
| docs-site/guide/stripe-donations.md | 37 | keep | User guide |
| docs-site/guide/tracking-and-consent.md | 27 | keep | User guide for 0011 |
| docs-site/guide/two-factor.md | 35 | keep | User guide |
| docs-site/guide/vps.md | 50 | keep | Cloudflare optional. Matches 0002 |
| docs-site/reference/api.md | 175 | keep | Generated |
| docs-site/reference/tools.md | 175 | keep | Generated |

This pull request also adds this review and root `ARCHITECTURE.md`. They stay after the cut.

## ADR 0039 open questions

Recommendations, not decisions. Evidence is from this commit.

1. **Alt text at upload, on every client, with `decorative: true` allowing an empty alt.** The token path already requires this (`server/services/agent/media.ts:193`, `server/services/agent/gateway.ts:1128`). `set_alt_text` requires it on both doors (`server/services/agent/gui-infra.ts:163`, `server/services/agent/media.ts:165`). A photo with no alt blocks publish (the `upload_media` tool text at `server/services/agent/operations.ts:1180`). The GUI upload does not: `uploadMedia` (`server/services/media.ts:217-288`) stores `alt: null` and `decorative: false`. One rule means that function grows the same check. Empty alt stays legal only with the flag.

2. **One API under `/api/v1` on the same host. Old `/agent/v1` paths and retired tool names stay as aliases for one release. Token callers bypass Cloudflare Access the way `/agent/*` does today.** Two doors are what drift: `invoke()` branches at `operations.ts:2226` and `:2250`. Access cannot sign in a connector, which is why the bypass exists (`server/middleware/00.access.ts:9-12`, path prefix `/agent`). Moving bearer calls to `/api/v1` means that bypass has to cover the API paths a token uses, or those calls start failing closed. Browser calls stay on the session cookie, the CSRF origin check and two-factor. A separate API hostname is the other option ADR 0018 already allows; it is a second door, which is the thing 0039 is closing.

3. **Drop the unused assistant task types until those panels are built.** `TASK_TYPES` is `new_page`, `page_edit`, `template`, `brand_design`, `alt_text` (`shared/ai-tasks.ts:6`). The app starts only `page_edit` (`app/composables/useAssistant.ts:69`). `template` and `brand_design` list `get_template`, `set_template_rules`, `set_brand_tokens`, `list_themes` and `run_contrast_checks`, which are not operations (`shared/ai-tasks.ts:33-34`). Tests still open `new_page`, `template` and `brand_design`. Drop those four from the product until a panel calls them, and amend 0012's screen list. Keep the one-target rule.

4. **Build forgot password. Remove the Memory and notifications routes until they are designed.** Mail transport is settled (0015): Gmail when connected, outbox otherwise (`server/services/email.ts:54-60`). 0037's install fallback is not required to send a reset from a site that has Gmail. The routes exist (`server/api/v1/auth/password/reset-request.post.ts`, `reset.post.ts`) and no page calls them (no match under `app/`). Memory routes exist (`server/api/v1/memory/`) and chat tells people to delete a note in Settings, Memory (`server/services/agent/chat-ops.ts:203`). There is no Memory screen. `server/api/v1/notifications/index.get.ts` has no caller under `app/`. Building those two screens now would invent a design. Deleting the routes and the chat sentence stops the lie. Forgot password is the one to build, against the routes that already exist.

5. **No idempotency keys now.** Nothing in the app sends one. The only `idempotency_key` is the field Turnstile's own API wants (`server/services/turnstile.ts:69`). A retried create can insert twice. Adding keys while each operation has two schemas means two doors invent two headers. Revisit after there is one REST API, or not at all. Not now.

## Follow-up pull requests

Each one is small. None of them is this pull request.

1. **Status lines.** `Retired` on 0006, with the reason (never built; `site/` is marketing; plugins are the extension path). `Superseded by 0021` on 0007 for the one-site and Access-required halves, pointing at ARCHITECTURE.md for Compose. `Superseded in part by 0039` on 0018 only after 0039 is accepted. Add `Enforced by:` where a test already exists, including 0016 (`tests/xai-oauth.test.ts`) and 0022 (`tests/preview-links.test.ts` for D1, D2, D4, D5). Add the four `not enforceable` lines 0040 already chose (0001, 0008, 0012, 0024). Do not edit decision bodies.

2. **Accept 0039 and 0040** (PRs #287 and #290), with 0040's baseline adjusted as below. No new checks in that acceptance.

3. **Current-truth edits.** Stub `docs/02-architecture.md`. Fix the `invoke()` / `can()` sentences in `docs/01-principles.md`, `docs/14-api.md`, `docs/positioning.md`. Fix `docs/open-questions.md`, `docs/tutorials/first-site.md`, `docs/spikes/README.md`. Point `docs/README.md` at ARCHITECTURE.md.

4. **Cut pages.** Delete `docs/10-essentials.md`, `docs/multisite-scoping.md`, `docs/agent-gateway-plan.md`. Merge `docs/19-admin-redesign.md` into `docs/04-gui.md`. Shrink `docs/09-roadmap.md`.

5. **0040's scripts, in 0040's order,** minus the checks this review drops: no `site/` folder allow-list, no "publish must run Vite", no "exactly one site" assertion. The rights ratchet baselines today's `can()` sites. It does not pretend `authorise()` exists.

### 0040 backlog, before and after

0040's count on this commit: **36 accepted records** (0026 is Proposed, the 0035 notes are not a decision, 0039 is not on `main`). **14** name a check CI already runs. **4** are `not enforceable` (0001, 0008, 0012, 0024). **18** are the backlog.

| Move | Effect |
| --- | --- |
| Retire 0006 | Leaves the accepted set and the backlog. No `site/` check |
| Supersede 0007 | Leaves the accepted set. It was in the 14 (operator tests), not the 18. Those tests stay, cited from 0035 once that ADR has a real line. No one-site check is added |
| 0016 and 0022 gain `Enforced by` for tests that already exist | Each leaves the backlog. 0022's line covers the decisions 0030 did not replace |
| 0018 superseded in part by 0039 | Stays accepted until 0039 is accepted, so it stays in the 14 for now |
| 0039 and 0040, once accepted | 0039 joins the backlog until its registry and boundary tests exist. That is a check we want. It is not one of the 18 |

**Before:** 18 backlog, 14 with a check, 4 not enforceable, 36 accepted.

**After these verdicts, before 0039 is accepted:** 15 backlog, 15 with a check, 4 not enforceable, 34 accepted. 15 + 15 + 4 = 34.

**After 0039 is accepted and before its tests exist:** backlog 16 (the 15, plus 0039). 0018 moves out of the "has a check" set when its status says superseded, and its thin-adapter test remains in the tree until the boundary test replaces it.

## Open questions

Seven. Each has a recommendation.

1. **Alt text.** Require it on every upload, and allow an empty alt only with `decorative: true`. The token door already works this way. The GUI upload does not.
2. **One API address.** `/api/v1` on the same host, old paths as aliases for one release, and the Access bypass extended to token calls. A separate hostname is a second door.
3. **Assistant tasks.** Remove `new_page`, `template`, `brand_design` and `alt_text` until a screen opens them. Keep `page_edit` and the one-target rule.
4. **Missing screens.** Build the forgot-password page on the routes that exist. Delete the Memory and notifications routes, and the chat sentence that points at Settings, Memory, until those screens are designed.
5. **Idempotency keys.** Not now. Revisit after one REST API, or do not add them.
6. **Size caps, before any size check exists.** New files at most 400 lines (35 files are over that today and may only shrink). New functions at most 80 lines. Complexity at most 20 once ESLint exists. The function baseline must come from the TypeScript AST, not from a regex.
7. **ADR 0026.** It is still Proposed, and the showcase is on `main`. Accept it. Published-site glass is already 0027. Accepting 0026 does not add a 0040 check beyond the glass tests 0027 already has.
