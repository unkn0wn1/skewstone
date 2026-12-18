# 0040: Delivery pipeline: gates, staging and upgrades

- **Status:** Proposed. Spencer decided the shape on 15 December 2026. The two additions the same day are part of it: Husky is required, beside CI, and the checks police architecture and coding rules. The record stays Proposed until he approves the pull request.
- **Date:** 2026-12-15
- **Builds on:** [0003](0003-static-output.md) (a release is a directory and a symlink), [0005](0005-rollback-and-approval.md) (access is the only rule), [0024](0024-skewstone-com-own-install.md) and [0025](0025-multisite-delivery-plan.md) (where skewstone.com lives), [0028](0028-local-backups.md) (back up before an upgrade), [0029](0029-every-write-undoable.md) (undo on every mutating op), [0035](0035-one-policy-path-and-one-account-per-person.md) (one policy path), [0038](0038-audit-log.md) (the audit log) and [0042](0042-one-core-and-ai-parity.md) section 3 (the enforcement list, Proposed). 0042 is not Accepted, so those checks are not required yet.

## Context

Spencer wants coding standards, anti-patterns and accepted decisions to hold before code lands, so an Accepted ADR stays in force. The repository is public. Cloud agents write most of the code. GitHub Actions already runs five jobs on every pull request and every push to `main` (`.github/workflows/ci.yml`):

| Job | What it runs |
| --- | --- |
| typecheck and unit tests | `npm run typecheck`, then `npx vitest run` |
| docs site | `npm --prefix docs-site run build` |
| API tests | `npm run test:api` |
| e2e tests | `npm run test:e2e` (`tests/e2e`, `playwright.config.ts`) |
| published site quality | Lighthouse, then axe (`playwright.a11y.config.ts`) |

`docs/releasing.md` says `main` is protected, those checks must pass, and nobody force-pushes. There is no ESLint config, no Prettier config, no Husky, and no lint script. `eslint` appears only as a peer inside the lockfile. The import rules that exist are vitest walks: `tests/api-v1-thin-adapters.test.ts`, `tests/server-no-app-imports.test.ts`, `tests/multisite/env-guard.test.ts`. There is no dependency-cruiser config, and this record does not add one. New checks follow those walks: one TypeScript or shell script, called by the hook and by CI.

`authorise()` is not a function. Rights are `can()` and `requireCan()`, called from services and from a few allowlisted routes. `operationRight()` in `server/services/agent/discovery.ts` returns `page.edit` or `page.read` when an operation has no explicit right, so a new operation does not fail the build.

The content installs are not disposable. skewstone.com is its own install (ADR 0024; its scripts are in the maintainers' private ops repository). Its `publish-marketing.sh` copies the published HTML to the public host. ADR 0025 stage 7, which imports that install onto the multisite install, is still planned. The multisite install is live at stage 6. Its `deploy.sh` backs up the database, builds an image tagged with the commit, recreates the stack and polls health. It does not run Playwright, it does not check MCP, and it does not roll back on a failed health check. `docs/how-to/deploy-and-rollback.md` says a failed migration means starting the previous image against the backup taken first.

Migrations `0013_access_in_install.sql` and `0016_changes_table.sql` drop columns and a table after copying the data. The previous release's code cannot read the database those migrations leave behind. Rollback across those versions already depends on the backup.

## Decision

### CI and Husky are both required

CI is the gate that branch protection can require. A hook cannot be that gate: `git commit --no-verify` skips it, and a fresh clone that never ran `npm install` has no `core.hooksPath`, so Git runs nothing. A worktree of a clone that has run `npm install` uses the committed `.husky/_` runner.

Husky is still required. It runs the same checks before the push, so an agent does not open a pull request that fails CI and then needs a fix. Both exist for that reason.

- `prepare` is `husky`. `postinstall` stays `nuxt prepare`. `npm install` and `npm ci` install the hooks, including on a cloud agent. Husky points `core.hooksPath` at `.husky/_` and rewrites that directory. The runner is committed so a new worktree has it without a second install. A pre-push whose stdin is only deletions (every local sha all zeros) exits before typecheck and tests. An empty ref list still runs them.
- The standing rule for agents goes in `AGENTS.md` at the repository root. The repository has no `AGENTS.md`, no `CLAUDE.md` and no `.cursor` rules. The rule is: run the hooks on every commit, never pass `--no-verify`, and if a hook fails, fix the cause before committing again.
- Each check is one script under `scripts/checks/`. The hook and the workflow call that script. A command is not copied into both places.
- Pre-commit stays fast. It runs lint and format on the staged files (lint-staged), the secret scan, and the other text checks in the catalogue (changelog, `any` and suppressions, TODO comments).
- Pre-push runs typecheck, the unit tests that touch the changed files when `vitest related` resolves this repository's aliases, and the architecture scripts. The trial of `vitest related` is part of the Husky pull request. If it misses tests, pre-push runs typecheck and the architecture scripts, and the full unit run stays in CI.
- The full e2e suite, the API suite, the docs site build and published-site quality stay CI-only.

### Checks

A check fails the script. The script fails the hook and the CI job. Architecture checks are scripts, not ESLint rules: the gates that exist are file walks, and a call graph is the TypeScript compiler API, which is already a dependency.

Lint and format still need a tool. The repository has neither. One pull request adds ESLint (flat config; the lockfile already peers `eslint` at `>=9.39`) and Prettier, behind `scripts/checks/lint.sh`. That pull request lands before Husky, so the pre-commit hook has a command to run.

#### Catalogue

| Check | Rule | ADR | How it is detected | When |
| --- | --- | --- | --- | --- |
| Secrets | A commit does not add a secret. The signing key for official plugins lives on maintainer machines, and the repository is public. | Coding rule. [CONTRIBUTING.md](../../CONTRIBUTING.md) already documents gitleaks. `.gitleaks.toml` is the config. | `gitleaks`, that config. Pre-commit passes `--staged`. CI runs `gitleaks detect`. One script, `scripts/checks/secrets.sh`. The binary is not an npm dependency. CI installs a pinned release. A missing binary fails the script. | Pre-commit and CI |
| Writes | No database write outside `invoke()` or a service `invoke()` reaches, except a named baseline. | [0042](0042-one-core-and-ai-parity.md) section 3, [0029](0029-every-write-undoable.md) | TypeScript AST. A drizzle `insert`, `update` or `delete`, or a SQL string that writes, is forbidden in `server/api`, `server/routes`, `server/middleware` and `app`. That ban passes today. The only `.update(` under `server/api` is a hash in `demo/reset.post.ts`. The `.delete(` hits in `app/` are `Set.delete`. Service and script files that write and are not imported from the operation registry (`server/services/kits/apply.ts`, jobs, seed, migrations) are a committed baseline. A new file on that list fails. The baseline shrinks as [0042](0042-one-core-and-ai-parity.md) moves kit apply and the CLI onto `invoke()`. | Pre-push and CI |
| Routes | No HTTP route beyond the generated router, the MCP endpoint and the transport list. | [0042](0042-one-core-and-ai-parity.md) section 3 | There is no generated router yet. Until it exists, every file under `server/api` and `server/routes` is either on the transport list or a thin adapter (decode, `invoke()`, encode), which is the scan `tests/api-v1-thin-adapters.test.ts` already runs for `server/api/v1`. The transport list is `server/api/v1/ALLOWLIST.md` plus the four files in `server/routes`: `agent/mcp.ts`, `agent/v1/[...slug].ts`, `fonts/[file].get.ts`, `s/[...path].ts`. When the generated router lands, the check becomes those three kinds of file and nothing else. | Pre-push and CI |
| Rights | No new rights check outside the policy path. Flag a new `can()`, `requireCan()`, or a direct role or operator comparison. | [0035](0035-one-policy-path-and-one-account-per-person.md) | AST, with a baseline of today's call sites. `authorise()` does not exist. The allowed home today is `shared/roles.ts` and `operationRight` / `canCallOperation` in `server/services/agent/discovery.ts`. A new call site outside that home fails. The allowed home becomes `authorise()` when ADR 0035's module is the only caller. | Pre-push and CI |
| Parity ratchet | A new registry operation has a role-matrix entry and a REST/MCP parity case. | [0005](0005-rollback-and-approval.md), [0042](0042-one-core-and-ai-parity.md) section 3 | Compare `allRegisteredOperations()` with a committed list of names. The list starts as the names on `main` the day the check lands. A new name fails until the same pull request adds the matrix row and the parity case. The list does not claim the older operations already have a case. `operationRight()` cannot be that check: a missing entry becomes `page.edit` or `page.read`. | Pre-push and CI |
| Dependencies | `package.json` does not depend on Gissen, Page Composer or Puck. | [0014](0014-first-party-vue-editor.md) | Read the dependency names in `package.json` and `package-lock.json`. None of those names are dependencies today. | Pre-push and CI |
| ADR field | An Accepted ADR names its check, or says why a test cannot see it. | This record | Parse the `Status` line of each file in `docs/decisions/`. Proposed records and `0035-pluggable-authentication-notes.md` (Design notes, not a decision) are skipped. The rule is below. | Pre-push and CI |
| Changelog | A change under `server/`, `shared/` or `app/` adds a fragment in `changes/unreleased/`. | [CONTRIBUTING.md](../../CONTRIBUTING.md), tightened here for those three trees | Diff. Pre-commit looks at the staged paths and the branch. CI looks at the whole branch against `main`. A fragment already on the branch satisfies a later commit. Tests, docs and scripts do not require one. | Pre-commit and CI |
| Types | No `any`. No `@ts-ignore`, `@ts-expect-error` or `eslint-disable` without a reason on that comment. | Coding rule | AST for `any` used as a type, so the English "as any" in comments does not match. Comment scan for the three suppressions: the same comment, or the line above, says why. Scope is `server/`, `shared/`, `app/` and `scripts/`. `tests/` is out of scope (`as any` is used throughout the suites). A file whose first comment says `Generated` is out of scope (`server/services/fonts-data.ts` is generated and carries a blanket `eslint-disable`). There is no `@ts-ignore` or `@ts-expect-error` in the tree today. | Pre-commit and CI |
| TODO | A `TODO` or `FIXME` in a comment names an issue: `TODO(#123)` or the issue URL. | Coding rule. `tests/agent-undo-policy.test.ts` already fails on a leftover `TODO(0029)`. | Comment scan. String literals are ignored, so the placeholder word lists in `shared/kits/sample-content.ts` and `shared/checks.ts`, and the `TODO(0029)` helper in `server/services/agent/undo.ts`, stay as they are. No code comment uses `TODO` or `FIXME` today. | Pre-commit and CI |

These already run inside `npx vitest run`. They stay there. The pre-push hook runs them when `vitest related` selects their files, and CI runs the full suite. They do not become a second copy of the assertion:

- Undo on every mutating operation, and a read declares none: `tests/agent-undo-policy.test.ts` (ADR 0029).
- `server/` and `shared/` do not import `app/`: `tests/server-no-app-imports.test.ts`.
- CSS byte caps: `tests/theme-budget.test.ts` and `shared/css/limits.ts`.
- Agent static context under 128k tokens: `tests/agent-mcp.test.ts`.
- Site paths come from the resolver: `tests/multisite/env-guard.test.ts` (ADR 0025).
- Every block has a Zod props schema: `defineBlock` in `shared/blocks/define.ts` (ADR 0010). It refuses a props schema that is not a Zod object, and it throws if a version has no migration. Block tests parse each sample.

Two candidates are not in the catalogue.

**Page types do not get a validator check.** A page type is a template row with an `allowedBlocks` list (`server/services/plugins/page-types.ts`). The page document schema validates the sections. There is no per-type Zod schema to require.

**Audit on non-undoable writes waits for ADR 0038's field.** The registry records undo. It does not record an audit event. `tests/audit-record.test.ts` and `tests/audit-append-only.test.ts` are named in ADR 0038 and are not in the tree. A search for `audit(` cannot tell a write that audits inside a callee from a write that skips it. When an operation carries the audit declaration ADR 0038 describes, `tests/agent-undo-policy.test.ts` grows the matching assertion in that same change. It is not a script before then.

#### No Accepted ADR without a gate

An Accepted ADR has one of these lines:

- `Enforced by:` followed by one or more paths that exist in the repository.
- `not enforceable:` followed by the reason. This is for a decision a test cannot see: a product choice, or which machine hosts a site. It is not a way to skip a check that could be written.

The test fails when an Accepted ADR has neither line. Paths must exist, except the backlog below: those ADRs are a baseline inside the test. The baseline may only shrink. A new Accepted ADR cannot be added to it. Removing a number from the baseline means that ADR now has a real path or an honest `not enforceable` line.

Counted on `main` at `959300b`, after [0039](0039-core-operations-layer.md) landed. Thirty-six Accepted records, including the 0020 addendum. Proposed ADR 0026, [0039](0039-core-operations-layer.md) (superseded by [0042](0042-one-core-and-ai-parity.md)), and the 0035 design notes are not in the count.

**Fourteen have a check CI already runs.** Four of those cover only the slice named here.

| ADR | Check |
| --- | --- |
| 0002 | `tests/nginx-config.test.ts` asserts no file under `deploy/` mentions `varnish`. The Cloudflare half was relaxed to a recommendation and has no check. |
| 0007 | `tests/operator-grant.test.ts` and `tests/permissions.test.ts` cover the operator flag. The one-site half is superseded by ADR 0021. |
| 0010 | `defineBlock` (`shared/blocks/define.ts`) plus the block sample tests. |
| 0018 | `tests/api-v1-thin-adapters.test.ts`. Slice: `server/api/v1` only. |
| 0019 | `tests/css-sanitize.test.ts`, `tests/css-prefix.test.ts`. |
| 0020 | `tests/plugins-signature.test.ts`, `tests/plugins-manifest.test.ts`, `tests/plugins-scripts.test.ts`. |
| 0021 | The gate tests in `tests/multisite/`. |
| 0023 | `tests/demo-agent.test.ts`, `tests/api/demo-agent.test.ts`. |
| 0025 | Those same stage tests, including `tests/multisite/import.test.ts` for the stage 7 import. The order of the stages has no check. |
| 0027 | `tests/glass.test.ts`, `tests/e2e/glass-layout.spec.ts`. |
| 0028 | `tests/backup.test.ts`, `tests/api/backups.test.ts`. |
| 0029 | `tests/agent-undo-policy.test.ts`. |
| 0031 | `tests/multisite/person-tokens.test.ts`, `tests/multisite/token-adoption.test.ts`. |
| 0036 | `tests/agent-token-expiry.test.ts`. |

**Twenty-two have no check.** Four are `not enforceable`. Eighteen are the backlog.

| ADR | Why there is no check |
| --- | --- |
| 0001 | `not enforceable:` the repository is a Nuxt app. Choosing another framework is a new ADR. |
| 0003 | Golden HTML locks renderer bytes. Nothing fails if the public site starts rendering on each request. |
| 0004 | The compile-once split is how publish works. Nothing fails if a publish runs a full Vite build. |
| 0005 | Parity tests cover named areas. Nothing fails when a new operation skips a door. `operationRight()` fills a gap with `page.edit` or `page.read`. |
| 0006 | Nothing limits `site/` to `blocks/`, `themes/` and `migrations/`. |
| 0008 | `not enforceable:` the v1 editor layout. |
| 0009 | Nothing forbids a second database or a queue service beside the job table. |
| 0011 | `tests/consent.test.ts` and the tracking tests cover the feature. Nothing forbids a raw script slot. |
| 0012 | `not enforceable:` which v1 screens show the AI panel. |
| 0013 | Nothing fails if renditions are made on read instead of at upload. |
| 0014 | The named editors are not dependencies. Nothing fails if they are added. The dependency check above is the one to add. |
| 0015 | `tests/mail.test.ts` covers the Gmail path. Nothing forbids a second mail transport. |
| 0016 | `tests/xai-oauth.test.ts` covers the feature. |
| 0020 addendum | Demo tests cover sandbox behaviour. Nothing scans that a reset touches only the caller. |
| 0022 | `tests/preview-links.test.ts` covers the feature. D3 is superseded by ADR 0030. |
| 0024 | `not enforceable:` which install hosts skewstone.com. |
| 0030 | `tests/agent-preview-links-token.test.ts` covers tokens. Nothing fails if a handler rejects a principal kind. |
| 0032 | `tests/api/mcp-contract.test.ts` has a credential-ops case. Nothing scans every credential op for a second rulebook. |
| 0033 | `tests/audit-mcp-tools.test.ts` expects the exception sentence. Nothing fails if the three ops are registered for MCP. |
| 0035 | The scans named in the ADR (only the policy module reads the operator flag; every mutating op maps to an action) are not in the tree. `authorise()` does not exist. `tests/operator-grant.test.ts` and `tests/api/operator-site-role-cap.test.ts` cover two rules. |
| 0037 | Nothing locks mail to the site, with the install mailer as the fallback. |
| 0038 | The tests named in the ADR are not in the tree. The triggers and the allowlist are not built. |

### Branch protection

`main` requires every CI check, including the check scripts as they land. No bypass for anyone, including admins and agents. `docs/releasing.md` already says `main` is protected and nobody force-pushes. This record adds the no-bypass rule and names the five jobs above as the set that is required today.

The live protection rule was not readable from this repository's token (the branch-protection API returned 403). Spencer sets the rule. The five jobs can be required before the new scripts exist. Each new job is added to the required set when its pull request merges.

### No self-hosted runner

GitHub Actions stays on GitHub-hosted runners. A self-hosted runner on the project's own host is rejected. The repository is public, so a pull request from a fork can run untrusted code on that runner. GitHub's own documentation warns against self-hosted runners for public repositories.

### Staging

A new, empty container is staging and nothing else. It does not hold the content installs and it does not hold the client's production container.

On every green push to `main` it does a clean install, creates a site from the `riverside` kit (`shared/kits/riverside.ts`, the kit the public demo already builds), publishes it, and serves it with that install's nginx and that install's build. It then runs:

- the Playwright suite in `tests/e2e` against the builder, with `BASE_URL` pointed at the install. The suite expects the seed `scripts/e2e-server.sh` already documents, so the staging install uses that seed.
- axe, with `playwright.a11y.config.ts`, against the published origin (`SITE_QUALITY_ORIGIN`).
- an MCP smoke against the deployed MCP endpoint: initialize, `tools/list`, and one read the seed token is allowed to call. `tests/api/mcp-contract.test.ts` stays the in-process CI suite. There is no deploy-time MCP script today; the staging script adds the smoke.

The result is a commit status on that commit.

**Pull.** A timer on the container polls for the latest `main` commit whose CI checks are green, then deploys it. The pattern for a timer on a container is the demo sweep timer (in the maintainers' private ops repository). GitHub holds no deploy key and no tailnet access. Nothing on the container is exposed inbound. The repository is public, so the clone needs no credential.

The status report uses a token that lives only on the container. It is a fine-grained personal access token for this repository only, with permission to write commit statuses and to read check runs, and nothing else. No contents write, no workflows, no administration.

### The content installs are upgrade-only

Staging is the install that is rebuilt from empty. The skewstone.com database is real content. So is the multisite install at stage 6. Neither is rebuilt from a kit on a merge.

An upgrade of a content install:

1. Takes a backup first (ADR 0028, `npm run backup`, or the database copy in `docs/how-to/deploy-and-rollback.md`).
2. Installs the new release beside the old one. The running release keeps serving.
3. Runs health (`GET /api/v1/health`, as that how-to documents), a smoke Playwright run, and the same MCP smoke as staging, against the new release.
4. Switches to the new release only after those pass. The switch is atomic: the previous image and the previous published tree stay in place until the switch.
5. On a failure, switches back and restores the backup if the new release ran migrations. The previous image is still on disk.
6. Reports the result as a commit status on the release commit. A notification channel is not chosen here.

It starts manual. The script deploys only when Spencer runs it. It becomes automatic after staging has passed **three** consecutive tagged releases with a clean run (install, e2e, axe, MCP smoke) and the CI upgrade test below has passed for each of those releases. A failed release restarts the count. Spencer flips the switch. The default is off.

The www install's `publish-marketing.sh` stays the copy of published HTML to the public host. An upgrade of the builder does not by itself publish that copy.

ADR 0025 stage 7 does not fix a slug. It says the import chooses one. Spencer's name for the site is `skewstone`. This record does not choose the slug.

### Migrations stay compatible with the previous release

A migration added after this record is expand/contract. It may add a column that the previous release's code can ignore (nullable, or a default). It does not drop, rename or narrow a column the previous release still reads. The drop is a later release, after that previous code is no longer the rollback target.

The gate is a CI job, not a review note. It installs the previous tagged release, seeds it, upgrades to the candidate, runs health and the MCP smoke, then rolls the code back and checks again. A migration that the old code cannot read fails the rollback half. The job does not replay `0013` or `0016`. Those already dropped columns. The previous release for the first run of this job is the first tag cut after this rule is in force.

The job is CI-only. It is slow, and it needs the previous tag.

### Follow-up, not part of this decision

Exporting skewstone.com as a kit, so staging rebuilds the real site on every merge and the site has git history, is a later decision. The kit format cannot represent that site today.

`siteKitSchema` in `shared/kits/schema.ts` is version 1, and `applyKit` in `server/services/kits/apply.ts` is the only writer. A kit is starter data (`docs/site-kits.md`). The limits that block a faithful export:

- At most 30 pages, and exactly one menu, whose key is `main`.
- `customCss` is at most 32,768 characters. Plugins are the literal `official` (every official plugin) or absent. A chosen subset does not fit.
- News posts are `daysAgo` plus paragraphs of plain strings, at most 24. They are not a dated archive.
- A picture is a file in the repository, generated artwork, or an SVG of at most 8,000 characters.
- There is no place for redirects, a glass toggle, site voice, domains, accounts, or revision history. Settings are `seo.allowIndexing` and `robotsTxt` only. Page types are an optional `extraBlocks` list.

The live pages are not in the repository, so this record cannot say whether the page count alone would fit. The gaps above are enough: an export would drop structure the site can have. Closing the gaps is a change to the kit schema, and it is not decided here.

## Rejected

- **Hooks as the only gate, or hooks as optional.** A hook does not run when someone passes `--no-verify`, and it does not run in a checkout that never installed it. CI is the gate. Husky is still required, so the failure happens before the pull request.
- **A self-hosted runner on the project's own host.** A public repository plus a fork pull request can run untrusted code on that network.
- **GitHub Actions deploying over Tailscale or SSH.** That puts a deploy credential and a path onto the private network in GitHub's hands. The container pulls. GitHub holds neither a deploy key nor tailnet access.
- **Rebuilding a content install from empty on each green main.** Those databases are real content. Staging is the empty container.
- **dependency-cruiser, or a second copy of a rule inside an ESLint plugin.** The repository's gates are scripts and vitest walks. One script per check keeps the hook and CI on the same command.

## Implementation plan

Each line is one pull request, except the two steps Spencer does in GitHub and on the host. Order is by what a bad merge can do. The secret scan, the write-path check and the rights check come first.

1. **Secret scanner.** `scripts/checks/secrets.sh`, and a CI step that runs it. The hook starts calling it in the Husky pull request.
2. **Write-path check.** The AST script and the baseline of writers that are not reached from the registry.
3. **Route check.** Extend the thin-adapter scan to all of `server/api` and to `server/routes`, with the transport list above.
4. **Rights ratchet.** Baseline of today's `can()` and role comparisons. New call sites fail.
5. **Dependency ban** for ADR 0014, so the next pull request can name a real file.
6. **`Enforced by` field and its test.** Fill the fourteen paths, the four `not enforceable` lines, and the baseline of eighteen. The test fails a new Accepted ADR that has neither.
7. **Parity ratchet.** The committed list of operation names. Filling a case for each older operation is later work, one area at a time, and is not a line in this plan.
8. **Changelog fragment check.**
9. **`any` and suppression check.**
10. **TODO comment check.**
11. **ESLint, Prettier, and `scripts/checks/lint.sh`.** Lands before Husky.
12. **`AGENTS.md`.** The standing rule. Its own pull request.
13. **Husky.** Its own pull request. `prepare` installs the hooks. Pre-commit runs lint-staged, the secret script, and the text checks. Pre-push runs the typecheck script, the architecture scripts, and `vitest related` if the trial works. The typecheck step in `.github/workflows/ci.yml` calls the same typecheck script.
14. **Branch protection.** Spencer. Every required check, no bypass for admins or agents. The five jobs now; each new job when it merges.
15. **Staging script, timer and status report.** Spencer creates the empty container and the fine-grained token (commit statuses and check-run read, this repository only, on the container only).
16. **CI upgrade test.** Previous tag, seed, upgrade, health and MCP smoke, roll back, check again. CI-only.
17. **Upgrade script for a content install.** Backup, install beside, health, smoke Playwright, MCP smoke, atomic switch, rollback on failure, commit status. Spencer runs it. Automatic stays off until he flips it, after three consecutive tagged releases have passed staging and this upgrade test.

## Consequences

- An Accepted ADR names the check that keeps it, or says why no test can. The eighteen without a check are a list with names, not a hope.
- A cloud agent that ran `npm install` has the hooks. The agent rule forbids skipping them. CI still rejects a branch that skipped them.
- Staging can go red without touching the content databases. A bad migration fails in CI, against the previous release, before Spencer runs an upgrade.
- The kit schema is unchanged. skewstone.com stays a database that is upgraded, not a kit that is reapplied.
