# Architecture

Read this first. It is the current shape of Skewstone. History stays in the ADRs under [docs/decisions/](docs/decisions/README.md). The Proposed records hold the rules. The other records are frozen until a follow-up adds a status line. When a record disagrees with the code, the code is what is true. [docs/reviews/2026-12-adr-consolidation.md](docs/reviews/2026-12-adr-consolidation.md) is the ballot.

It lives at the repository root, next to [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md). [docs/02-architecture.md](docs/02-architecture.md) should become a pointer here. It still says one site per install, and that `invoke()` runs `can()`.

Measured on `main` at `3ea5082`.

## Coding standards

These are the rules for new code. [ADR 0040](docs/decisions/0040-delivery-pipeline.md) (Proposed) is the check catalogue. Where a check does not exist yet, the paragraph says what to add. A baseline may only shrink: a file or function already over the cap is listed, and a change may make it shorter, not longer.

### Nice, clean, uniform code

Write the same kind of code in every file. One error shape (`{ error: { code, message, fields? } }`). One way to name an operation (the registry name, snake_case on the wire). Match the file you are editing until a formatter exists. ESLint (`eslint.config.mjs`) holds the layer boundaries and the size caps in [ADR 0052](docs/decisions/0052-code-layers.md). There is no Prettier config and no style ruleset. ADR 0040 adds those.

No `any`. A scan for `: any`, `as any`, `<any>` and `any[]` in `app/`, `server/` and `shared/` finds none. Five uses sit in `scripts/showcase/design.ts` and `scripts/showcase/landing.ts`. Those two files are the baseline. Tests are out of scope, as ADR 0040 says. The check is ADR 0040's types script: a new `any`, or a suppression (`@ts-ignore`, `@ts-expect-error`, `eslint-disable`) without a reason on that comment, fails the commit.

### Readability over complexity

Prefer the straight version a reader can follow top to bottom. A new function stays at or under **80 lines** and at or under **complexity 20** (ESLint's cyclomatic score).

Why 80 lines: most functions are short. Two that are not, read by hand, are `placeholderSample` in `shared/page-compose.ts` (lines 205–391) and `createPublishHandler` in `server/services/publish.ts` (it starts at line 77 and is still open past line 285). A regex count of function length is not accurate enough to publish as the baseline (braces inside regular expressions confuse it). `max-lines-per-function` and `complexity` in `eslint.config.mjs` enforce the two caps on the same product files as the boundary rules. `eslint-suppressions.json` is the baseline and may only shrink.

### DRY

One source of truth for each rule or fact. Extract shared code on the third copy, not on look-alike code. Two similar blocks can stay separate when they change for different reasons. The third copy of the same rule is the one that has to go.

The duplicate detector is [jscpd](https://github.com/kucherenko/jscpd), which is not installed. Add it as a check: a new clone of 15 lines or more fails. The baseline is the clones it reports on the day it lands (the architecture review on PR #287 found repeated helpers such as `need()`; this review did not re-count them). That list may only shrink. Do not extract a look-alike pair just to make the number go down.

### KISS

The fewest parts that do the job. SQLite and a `jobs` table, not a second database and not a queue service ([ADR 0051](docs/decisions/0051-stack-and-dependencies.md), `server/services/jobs.ts`). No Varnish ([ADR 0041](docs/decisions/0041-static-output-and-publishing.md); nothing under `deploy/` mentions Varnish). No Gissen, Page Composer or Puck dependency (ADR 0051). One `invoke()`, not a handler per client ([ADR 0042](docs/decisions/0042-one-core-and-ai-parity.md)). **Today** the nginx test covers the shipped config and checks for Varnish (`tests/nginx-config.test.ts`) and jobs are the table in `server/services/jobs.ts`. **Target** the dependency ban and the "no second queue" check, and `invoke()` as the only door (0042, plan PR 4 on PR #287).

### Separation of concerns

Seven layers. Imports point inward. [ADR 0052](docs/decisions/0052-code-layers.md) is the rule. Shared code may be imported by anything and imports nothing from `server/` or `app/`.

| Layer | Target path | Exemplar |
| --- | --- | --- |
| Transport | `server/api/*`, `server/routes/*`, later `server/adapters/{rest,mcp,chat}/` | `server/api/v1/site-parts/[id]/ops.post.ts` |
| invoke and the registry | `server/services/ops/` | `server/services/ops/invoke.ts`. Legacy `invoke()` at `operations.ts:2220` delegates |
| Operation | `server/services/ops/<area>/<op_name>.ts` | `server/services/ops/site-parts/edit_site_part.ts` |
| Policy | `server/services/policy/` | `server/services/policy/authorise.ts` |
| Domain service | `server/services/<domain>/` | `server/services/site-parts/draft.ts` |
| Repo | `server/repos/` | `server/repos/site-parts.ts` |
| Client | `app/composables/use*.ts`, pages and components display | `app/composables/useSitePartEditor.ts`, `app/pages/site-parts/[id].vue` |

**Today.** Most of the code is still on the old side of that table. The counts are in ADR 0052. `edit_site_part` is the one operation on the new path. `update_user` is the write #289 fixed inside the service: `updateUser` (`server/services/users.ts:89-90`) checks `users.manage` for every caller. ESLint holds the boundaries. `eslint-suppressions.json` is the baseline and may only shrink. Do not add a `can()` or a read of the operator flag outside `server/services/policy/`. `shared/roles.ts` keeps the ladder as data.

**Target.** The table above, for every operation. Adapters decode, call `invoke()` and encode. That is ADR 0042, plan PRs 4 and 5 on PR #287, started by 0052.

### Single responsibility

**Today.** `invoke()` branches for the GUI, for chat and for a token (`operations.ts:2226`, `:2236`, `:2250`) and runs a different function for each. Page editing in the browser stays on the three GUI-only ops (`GUI_ONLY_OPERATIONS` at `operations.ts:1987`).

**Target.** One operation does one thing: one input schema, one right, one execute, one undo kind, one audit record. Clients differ by transport only. The three GUI-only ops stay, as a surface limit that names ADR 0033. The registry test and the role matrix are ADR 0042, plan PRs 3 and 4.

### Small files

A file does one job and stays short enough to read in one sitting.

617 TypeScript and Vue files under `app/`, `server/`, `shared/`, `scripts/`, `glass/` and `modules/` (tests, `spikes/` and generated `fonts-data.ts` left out):

| | Lines |
| --- | ---: |
| Median | 49 |
| 90th percentile | 266 |
| 95th percentile | 420 |
| Longest | 3,223 (`server/services/render.ts`) |

96 files are over 200 lines, 48 over 300, **35 over 400**, 23 over 500, 8 over 800, 6 over 1,000. After `render.ts` the longest are `server/services/agent/operations.ts` (2,280), `shared/blocks/library.ts` (1,524), `server/services/agent/admin-operations.ts` (1,328), `server/services/agent/gateway.ts` (1,314) and `shared/theme-css.ts` (1,219).

**New files stay at or under 400 lines.** Why 400: the median file is 49 lines, so this is not a target for ordinary files. It sits at the current 95th percentile (420). It catches the tail. A 300-line cap would freeze 48 files, including ordinary services, before anyone has split them. `max-lines` in `eslint.config.mjs` enforces the cap and counts every line, including blanks and comments, on the same product files as the boundary rules. It reports the same 35. `glass/` and `modules/` are outside that lint and add no file over 400. Those rows in `eslint-suppressions.json` are the baseline and may only shrink. The six over 1,000 get split when their area is rewritten, not in a drive-by.

## Themes

Each theme is one live ADR. **Today** is what the code does, with a citation. **Target** is decided and not built, with the pull request in the [plan](docs/reviews/2026-12-architecture-review.md#pr-plan) that delivers it.

### Static output and publishing

[ADR 0041](docs/decisions/0041-static-output-and-publishing.md).

**Today.** Publish writes the changed pages with Vue, hard-links the rest, and switches a symlink (`server/services/publish.ts`, `server/services/release.ts`). nginx serves the files. Renditions are made at upload. No Varnish. Cloudflare is recommended. There is no Vite compile step.

**Target.** The same rules. Alt text is required where an image is used, not at upload ([ADR 0042](docs/decisions/0042-one-core-and-ai-parity.md) section 8, item 1). Built in plan PR 15.

### One core and AI parity

[ADR 0042](docs/decisions/0042-one-core-and-ai-parity.md). That record states 0039 in full. The short form:

**Today.** Legacy `invoke()` (`operations.ts:2220`) authorises nothing. It branches for the GUI, chat and a token. `edit_site_part` is delegated to `server/services/ops/`, which calls `authorise()` (ADR 0052). Two HTTP APIs are mounted, `/api/v1` and `/agent/v1`. MCP is JSON-RPC in process at `/agent/mcp`. Kit apply and jobs call services directly. `update_user` checks `users.manage` in the service (#289). An assistant session is bound to one target and that task's tools (`checkToolCall` in `shared/ai-tasks.ts`). Access is the role. The server does not ask a person to confirm. Tool text still tells the model to (`mcp-docs.ts`, `HINT_DELETE`), and `remove_plugin_data` still requires a typed phrase. Content edits are drafts until publish, and publish follows the role, for a person and a token alike. The writes that cannot be undone are the table in ADR 0042.

**Target.** `invoke(op, input, principal)` is the only way in, for the GUI, REST, MCP, the CLI, jobs and kit apply. It calls `authorise()` for every operation (plan PR 4) and the role-matrix test fails CI when a check is missing (plan PR 3). One REST API, generated from the registry, is the only HTTP API (plan PR 8). It serves a bearer token or a session, never both, with snake_case bodies. MCP is JSON-RPC over HTTP or stdio at `/mcp` and calls `invoke()` in process. It never calls our own REST API over HTTP. Transport endpoints are sign-in, file streaming, OAuth callbacks, the assistant event stream and health. The six twin reads merge. There is no confirmation step. Role decides, including operator-only `delete_site`. A plugin's outside origins are part of the one install, enforced by the page Content-Security-Policy, and written on the audit row. Site data is reversible (undo, or a soft delete kept for 30 days) and audited. The 30 days cover the bin, `delete_site` and `remove_plugin_data`. Secrets are the exception: `write_secret` is a one-way overwrite, audited by name and who, never the value. User-level and global commands need not be reversible, and they are still audited. Undo and audit are written in the same transaction as the write (plan PR 7). Install, seed and the demo golden call `invoke()` as the system principal (plan PR 20). There is no separate agents API, and MCP does not call our REST API over HTTP. There is no AI-only rulebook. The risk that an agent is tricked into something its role allows is accepted.

### Access, roles and tokens

[ADR 0043](docs/decisions/0043-access-roles-and-tokens.md).

**Today.** The role of the person is the allow rule, implemented as `can()` scattered through services. A token is that person, lives in `install.db`, expires in 90 days unless "never" was chosen, and may only be narrowed. Preview links are read-only, at `/s/<secret>` on the builder host, pinned, off by default, and follow the same role checks. `authorise()` decides `edit_site_part` (ADR 0052). The other operations are not on it yet. There is no promotion pause.

**Target.** `authorise()` inside `invoke()` is the one decision (0042, plan PR 4). The pause when an owner becomes an operator is the ADR 0036 step after plan PR 10.

### Undo and audit

[ADR 0044](docs/decisions/0044-undo-and-audit.md).

**Today.** Site content that goes through `invoke()` with a snapshot or draft undo can be reversed. Access changes are audited, not undoable. Several site-data writes cannot be undone or skip `invoke()` (the table in ADR 0042). `tests/agent-undo-policy.test.ts` checks the declaration. `audit()` exists. Four call sites still insert their own SQL. Triggers that refuse update and delete are not in the tree. Site deletion removes the directory at once.

**Target.** Site data is reversible, by undo or by a soft delete kept for 30 days, and audited. The 30 days cover the bin, operator-only `delete_site` and `remove_plugin_data`. Secrets are the exception: `write_secret` is a one-way overwrite, audited by name and who, never the value. User-level and global commands need not be reversible, and they are still audited. The write, the undo record and the audit row are one transaction (0042, plan PR 7). Append-only triggers and one writer are the ADR 0038 step in that plan. Deleting a site keeps the directory for 30 days. It removes the directory at once today.

### Mail

[ADR 0045](docs/decisions/0045-mail.md).

**Today.** The transport is the Gmail API, behind `Mailer`, with a file outbox. `resolveMailer` picks the outbox, then Gmail, then nothing.

**Target.** Mail is per site, with an install mailer as the fallback. The ADR 0037 step in the plan, after plan PR 11. The transport stays Gmail.

### Multisite, install and backups

[ADR 0046](docs/decisions/0046-multisite-install-and-backups.md).

**Today.** One install, many sites, one SQLite file each, plus `install.db`. Backups copy the install and every site, with checksums. skewstone.com is still its own install.

**Target.** The constitution and the backup rule are built. Moving skewstone.com is unfinished work, not a rule.

### Content model

[ADR 0047](docs/decisions/0047-content-model.md).

**Today.** Versioned blocks, Zod props, JSON rich text, page types as data. Custom CSS is sanitised and prefixed. The right follows edit. The [Columns](docs/decisions/0047-content-model.md#columns) section of that record is accepted. The editor, the agent and the published page share it.

**Target.** The model stays. Callers reach it only through `invoke()` (0042, plan PRs 12 and 16).

### Plugins

[ADR 0048](docs/decisions/0048-plugins.md).

**Today.** A manifest, templates, CSS and assets. No server-side package code. Official packages are signed. No public marketplace. The `site/` layer was never built. Outside origins need a second install call (`confirmOrigins`). The page Content-Security-Policy carries the declared list, and an endpoint setting can add a confirmed origin when that block is rendered. The install audit row does not.

**Target.** The origins are part of the one install. Role decides. The list stays on the page policy and is written on the audit row. Plan PR 13 rewrites the plugin handlers onto one schema. A test that package code never runs is still to write.

### Demo

[ADR 0049](docs/decisions/0049-demo.md).

**Today.** One sandbox per visitor. Reset is of that copy. The agent door answers only on the configured private host, and a token names its sandbox.

**Target.** The same sandbox. The demo golden calls `invoke()` as the system principal (0042, plan PR 20). A check that reset touches only the caller is still to write.

### Liquid glass

[ADR 0050](docs/decisions/0050-liquid-glass.md).

**Today.** Vendored. One builder showcase page. On a published site, a per-site toggle, hooks in the markup, one injected runtime. Off is byte-identical (`tests/glass.test.ts`).

**Target.** The same. This theme is built.

### Stack and dependencies

[ADR 0051](docs/decisions/0051-stack-and-dependencies.md).

**Today.** Nuxt 4, SQLite, a jobs table. First-party Vue editor. Named tracking, with a raw head snippet only when custom code is on. Sign in with xAI is off unless the flag is set.

**Target.** The same stack. The dependency ban and the no-second-queue check are still to write. Jobs through `invoke()` as the system principal are 0042, not a second queue.

### Delivery

[ADR 0040](docs/decisions/0040-delivery-pipeline.md) (Proposed).

**Today.** Six jobs in `.github/workflows/ci.yml`. The `lint` job runs `npm run lint` and `npm run lint:suppressions`. Husky runs those lint rules on staged files at commit, and `npm run typecheck` plus `npm test` at push. ESLint covers the layer boundaries and the size caps (`max-lines`, `max-lines-per-function`, `complexity`). There is no Prettier config. `scripts/checks/lint-suppressions.mjs` fails when the suppressions file is out of date or a rule's count grew.

**Target.** CI on GitHub-hosted runners is the gate. Husky runs the same checks and is not the gate by itself. An accepted ADR names the test that keeps it. Content installs are upgraded, not rebuilt from empty. Migrations stay readable by the previous release. Staging and the upgrade script are not built. Gates attach to the twelve live records only. The count is in the review.
