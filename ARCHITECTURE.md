# Architecture

Read this first. It is the current shape of Skewstone, for a new contributor or agent. History stays in the ADRs under [docs/decisions/](docs/decisions/README.md). This file does not replace them. When they disagree with the code, the code is what is true, and the review in [docs/reviews/2026-12-adr-consolidation.md](docs/reviews/2026-12-adr-consolidation.md) says which record to trust.

It lives at the repository root, next to [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md). [docs/02-architecture.md](docs/02-architecture.md) is a longer explanation and is wrong in places (it still says one site per install, and that `invoke()` runs `can()`). A follow-up should turn that page into a pointer here.

Measured on `main` at `3ea5082`.

## Coding standards

These are the rules for new code. [ADR 0040](https://github.com/unkn0wn1/skewstone/pull/290) (Proposed) is the check catalogue. Where a check does not exist yet, the paragraph says what to add. A baseline may only shrink: a file or function already over the cap is listed, and a change may make it shorter, not longer.

### Nice, clean, uniform code

Write the same kind of code in every file. One error shape (`{ error: { code, message, fields? } }`). One way to name an operation (the registry name, snake_case on the wire). Match the file you are editing until a formatter exists. There is no ESLint config and no Prettier config today. ADR 0040 adds both, behind `scripts/checks/lint.sh`, before Husky.

No `any`. A scan for `: any`, `as any`, `<any>` and `any[]` in `app/`, `server/` and `shared/` finds none. Five uses sit in `scripts/showcase/design.ts` and `scripts/showcase/landing.ts`. Those two files are the baseline. Tests are out of scope, as ADR 0040 says. The check is ADR 0040's types script: a new `any`, or a suppression (`@ts-ignore`, `@ts-expect-error`, `eslint-disable`) without a reason on that comment, fails the commit.

### Readability over complexity

Prefer the straight version a reader can follow top to bottom. A new function stays at or under **80 lines**. Once ESLint lands, a new function also stays at or under **complexity 20** (ESLint's cyclomatic score).

Why 80 lines: most functions are short. Two that are not, read by hand, are `placeholderSample` in `shared/page-compose.ts` (lines 205–391) and `createPublishHandler` in `server/services/publish.ts` (it starts at line 77 and is still open past line 285). A regex count of function length is not accurate enough to publish as the baseline (braces inside regular expressions confuse it). The baseline is whatever the TypeScript AST check lists on the day it lands, and that list may only shrink. Complexity is not measured here, because nothing in the repository computes it yet. Do not invent a list of functions to freeze.

### DRY

One source of truth for each rule or fact. Extract shared code on the third copy, not on look-alike code. Two similar blocks can stay separate when they change for different reasons. The third copy of the same rule is the one that has to go.

The duplicate detector is [jscpd](https://github.com/kucherenko/jscpd), which is not installed. Add it as a check: a new clone of 15 lines or more fails. The baseline is the clones it reports on the day it lands (the architecture review on PR #287 found repeated helpers such as `need()`; this review did not re-count them). That list may only shrink. Do not extract a look-alike pair just to make the number go down.

### KISS

The fewest parts that do the job. SQLite and a `jobs` table, not a second database and not a queue service ([ADR 0009](docs/decisions/0009-sqlite-drizzle-and-jobs.md), `server/services/jobs.ts`). No Varnish ([ADR 0002](docs/decisions/0002-no-varnish-cloudflare-mandatory.md); nothing under `deploy/` mentions Varnish). No Gissen, Page Composer or Puck dependency ([ADR 0014](docs/decisions/0014-first-party-vue-editor.md)). One `invoke()`, not a handler per client, once [ADR 0039](https://github.com/unkn0wn1/skewstone/pull/287) is accepted. ADR 0040's dependency check is the gate for the named editors. The jobs-table and no-Varnish rules still need the lines ADR 0040 asks for; the Varnish half of 0002 already has `tests/skewstone-nginx.test.ts`.

### Separation of concerns

Four layers, and imports point inward only:

1. **GUI** (`app/`) draws screens and calls HTTP.
2. **REST** (`server/api/`, `server/routes/`, `server/middleware/`) authenticates, decodes, calls `invoke()`, encodes.
3. **Core** (`server/services/`, `shared/`) decides and applies the rules.
4. **Storage** (`server/db/`) is the schema and the migrations.

`tests/server-no-app-imports.test.ts` already stops `server/` and `shared/` importing `app/`. The other direction is not held: `invoke()` does not authorise (`server/services/agent/operations.ts:2222-2251` parses and dispatches; it does not call `can()`), and there is no `server/services/policy/` directory. ADR 0039's boundary test, and ADR 0040's rights ratchet, are the checks that close this. Until they exist, do not add a new `can()` or a new read of the operator flag outside `shared/roles.ts`.

### Single responsibility

One operation does one thing: one input schema, one right, one execute, one undo kind, one audit record. Clients differ by transport only. That is ADR 0039's rule, and it is not how the registry works today: `invoke()` still branches for the GUI, for chat and for a token (`operations.ts:2226-2250`) and runs a different function for each. Page editing in the browser stays on the three GUI-only ops in [ADR 0033](docs/decisions/0033-page-ot-stays-gui-only.md) (`GUI_ONLY_OPERATIONS` at `operations.ts:1987`). That exception is the one allowed second path, and it is named.

The check, when ADR 0039 is accepted, is `tests/architecture/registry.test.ts` as that record specifies. ADR 0040's parity ratchet is the gate that a new operation cannot skip a door.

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

**New files stay at or under 400 lines.** Why 400: the median file is 49 lines, so this is not a target for ordinary files. It sits at the current 95th percentile (420). It catches the tail. A 300-line cap would freeze 48 files, including ordinary services, before anyone has split them. The 35 files already over 400 are the baseline and may only shrink. The six over 1,000 get split when their area is rewritten (ADR 0039's area pull requests), not in a drive-by.

## Core promises

### One core, thin clients

A person, the builder assistant and an agent token reach the same operations and are allowed or refused by the role of the person, and by nothing else. Deny rules on a token only take rights away. [ADR 0005](docs/decisions/0005-rollback-and-approval.md) is that rule. The approval workflow in the original 0005 text is gone.

The shape Spencer decided on 15 December 2026, written up as [ADR 0039](https://github.com/unkn0wn1/skewstone/pull/287) (Proposed): one `invoke()` over one registry is the only way in. It validates, authorises, executes, and writes undo or audit. One REST API is generated from that registry. The GUI, the CLI and any later app are REST clients and send the same bodies. MCP is generated from the same registry and calls `invoke()` in process. There is no separate agents API. [ADR 0018](docs/decisions/0018-agent-gateway.md) built the registry, and also built two HTTP doors (`/api/v1` and `/agent/v1`) and a handler per client. Those two parts are what 0039 replaces. The code still has them.

Page OT (`apply_page_ops`, `undo_page_op`, `list_page_ops`) stays GUI-only ([ADR 0033](docs/decisions/0033-page-ot-stays-gui-only.md)). Preview links follow the same role checks for a person and a token ([ADR 0022](docs/decisions/0022-preview-links.md), [ADR 0030](docs/decisions/0030-preview-links-role-parity.md)).

### Validated blocks and page types

A page is a JSON document of versioned blocks. Props are Zod schemas, migrated forward on read. Rich text is a JSON tree, not HTML. [ADR 0010](docs/decisions/0010-zod-versioned-blocks-structured-rich-text.md). `defineBlock` in `shared/blocks/define.ts` refuses a props schema that is not a Zod object. The same schemas run for the editor, chat and tokens through `applyPageOps`. The public page is HTML the renderer wrote. Custom CSS is author text, sanitised, and prefixed per section at render ([ADR 0019](docs/decisions/0019-custom-css.md)).

### Undo for site content, audit for access

Undo covers what makes up the site: pages, blocks, sections, media, brand, nav, page types and publishes. Every mutating operation declares `draft`, `snapshot` or `exempt`. [ADR 0029](docs/decisions/0029-every-write-undoable.md), amended 15 December 2026. `tests/agent-undo-policy.test.ts` walks the registry.

Users, roles, the operator flag, invites, agent tokens (including pause-all) and account deactivation are not undoable. Undoing one would hand the access back. They are audited instead. [ADR 0038](docs/decisions/0038-audit-log.md) is the record of that log: append-only, a fixed set of fields, never a secret. The decision is accepted. The triggers, the field allowlist and `tests/audit-record.test.ts` are not in the tree. `audit()` in `server/services/audit.ts` is what runs today, and four call sites still insert into `audit_events` with their own SQL (`server/services/sign-in.ts:53`, `server/services/multisite/sites.ts:128`, `server/services/multisite/site-templates.ts:85`, `server/services/multisite/import.ts:263`).

Site rollback switches the release symlink and the database pointers together (`rollbackSite` in `server/services/publish.ts:344`, ADR 0005).

### Static HTML

Publish writes HTML, CSS and media into a new release directory and switches a symlink. nginx serves the files. The public site keeps working if the builder is down. [ADR 0003](docs/decisions/0003-static-output.md). A publish renders the changed pages with Vue's server renderer and hard-links the rest (`server/services/publish.ts:37`, `linkSync` in `server/services/release.ts:340`). [ADR 0004](docs/decisions/0004-incremental-publish.md). The Vite "compile once" step in that ADR was not built: `server/services/render.ts:3-4` says the bundle is hand-written. Do not add a gate that requires a Vite compile.

Cloudflare is recommended, not required. Caddy is the path without it. No Varnish. [ADR 0002](docs/decisions/0002-no-varnish-cloudflare-mandatory.md).

### Tokens, roles and expiry

A token is the person. It lives in `install.db` and may be narrowed, never widened. Each call is for the site in the URL, checked against that person's membership. [ADR 0031](docs/decisions/0031-person-scoped-tokens.md), [ADR 0035](docs/decisions/0035-one-policy-path-and-one-account-per-person.md), [ADR 0036](docs/decisions/0036-agent-token-lifecycle.md). Minting for someone else stays inside the minter's role ([ADR 0032](docs/decisions/0032-credential-actions-follow-role.md)).

Expiry defaults to 90 days. "Never" is a choice at mint time. `decideTokenExpiry` in `server/services/agent/token-expiry.ts` is the one function. Pausing tokens that someone else minted when the owner becomes an operator is decided in ADR 0036 and is not in the code (no `owner_promoted` reason anywhere). ADR 0035's `authorise()` is not a function yet.

### Mail

Sending is the Gmail API, behind a `Mailer` interface, with a file outbox for development. [ADR 0015](docs/decisions/0015-gmail-workspace-mail.md). `resolveMailer` in `server/services/email.ts:54-60` picks the outbox, then Gmail, then nothing. [ADR 0037](docs/decisions/0037-mail-per-site.md) says mail is per site, with an install-level mailer as the fallback. That fallback is not built.

### Delivery

CI on GitHub-hosted runners is the gate. Husky runs the same checks before the push and is not the gate by itself. An accepted ADR names the test that keeps it, or says why no test can. Content installs are upgraded, not rebuilt from empty. Migrations stay readable by the previous release. [ADR 0040](https://github.com/unkn0wn1/skewstone/pull/290) (Proposed). Staging and the upgrade script are not built.

### Multisite

One install, many sites. One SQLite file per site, plus `install.db`. One login, a role per site. [ADR 0021](docs/decisions/0021-multisite.md). Stages 1 to 6 are live; stages 7 and 8 (bring skewstone.com onto this install, then domains) are not. [ADR 0025](docs/decisions/0025-multisite-delivery-plan.md). Until stage 7, skewstone.com is its own install ([ADR 0024](docs/decisions/0024-skewstone-com-own-install.md)). [ADR 0007](docs/decisions/0007-single-site-install.md) is the old "one site per install" decision.

### Plugins

A plugin is a manifest, templates, CSS and assets. The server does not run package code. Official packages are signed. There is no public marketplace. [ADR 0020](docs/decisions/0020-plugins.md). The `site/` folder in [ADR 0006](docs/decisions/0006-site-layer.md) was the other extension path. It was never built: `site/` holds the marketing readme only. Do not gate it, and do not reuse that path for a later idea. The review recommends retiring 0006.
