# Architecture

Read this first. It is the current shape of Skewstone. History stays in the ADRs under [docs/decisions/](docs/decisions/README.md). Twelve live records hold the rules. The other records are frozen until a follow-up adds a status line. When a record disagrees with the code, the code is what is true. [docs/reviews/2026-12-adr-consolidation.md](docs/reviews/2026-12-adr-consolidation.md) is the ballot.

It lives at the repository root, next to [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md). [docs/02-architecture.md](docs/02-architecture.md) should become a pointer here. It still says one site per install, and that `invoke()` runs `can()`.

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

The fewest parts that do the job. SQLite and a `jobs` table, not a second database and not a queue service ([ADR 0051](docs/decisions/0051-stack-and-dependencies.md), `server/services/jobs.ts`). No Varnish ([ADR 0041](docs/decisions/0041-static-output-and-publishing.md); nothing under `deploy/` mentions Varnish). No Gissen, Page Composer or Puck dependency (ADR 0051). One `invoke()`, not a handler per client ([ADR 0042](docs/decisions/0042-one-core-and-ai-parity.md)). The dependency ban and the jobs-table check are still to write. The nginx test already covers the no-Varnish config (`tests/skewstone-nginx.test.ts`).

### Separation of concerns

Four layers, and imports point inward only:

1. **GUI** (`app/`) draws screens and calls HTTP.
2. **REST** (`server/api/`, `server/routes/`, `server/middleware/`) authenticates, decodes, calls `invoke()`, encodes.
3. **Core** (`server/services/`, `shared/`) decides and applies the rules.
4. **Storage** (`server/db/`) is the schema and the migrations.

`tests/server-no-app-imports.test.ts` already stops `server/` and `shared/` importing `app/`. The other direction is not held: `invoke()` does not authorise (`server/services/agent/operations.ts` parses and dispatches; it does not call `can()`), and there is no `server/services/policy/` directory. ADR 0042's boundary test, and ADR 0040's rights ratchet, are the checks that close this. Until they exist, do not add a new `can()` or a new read of the operator flag outside `shared/roles.ts`.

### Single responsibility

One operation does one thing: one input schema, one right, one execute, one undo kind, one audit record. Clients differ by transport only. That is ADR 0042. It is not how the registry works today: `invoke()` still branches for the GUI, for chat and for a token and runs a different function for each. Page editing in the browser stays on the three GUI-only ops (`GUI_ONLY_OPERATIONS`). That exception is the one allowed second path, and it is named.

The check, when ADR 0042 is accepted, is the registry boundary test that record names. ADR 0040's parity ratchet is the gate that a new operation cannot skip a door.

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

**New files stay at or under 400 lines.** Why 400: the median file is 49 lines, so this is not a target for ordinary files. It sits at the current 95th percentile (420). It catches the tail. A 300-line cap would freeze 48 files, including ordinary services, before anyone has split them. The 35 files already over 400 are the baseline and may only shrink. The six over 1,000 get split when their area is rewritten, not in a drive-by.

## Themes

Each theme is one live ADR. The link is the rule. This section is the map.

### Static output and publishing

[ADR 0041](docs/decisions/0041-static-output-and-publishing.md). Publish writes HTML, CSS and media into a release directory and switches a symlink. nginx serves the files. Changed pages are rendered with Vue; the rest are hard-linked. There is no Vite compile step. Renditions are made at upload. No Varnish. Cloudflare is recommended, not required.

### One core and AI parity

[ADR 0042](docs/decisions/0042-one-core-and-ai-parity.md). One registry, one `invoke()`, one REST API, MCP in process. The code still has two HTTP doors and a branch per client, and `invoke()` does not authorise. Page OT stays GUI-only.

### Access, roles and tokens

[ADR 0043](docs/decisions/0043-access-roles-and-tokens.md). The role of the person is the only allow rule. A token is that person, lives in `install.db`, expires in 90 days unless "never" was chosen at mint time, and may only be narrowed. Preview links are read-only, on a separate host, pinned, off by default, and follow the same role checks. `authorise()` and the promotion pause are not in the code.

### Undo and audit

[ADR 0044](docs/decisions/0044-undo-and-audit.md). Undo covers site content. Access changes are audited, not undoable. The declaration test exists. The append-only triggers do not. Four call sites still insert their own audit SQL.

### Mail

[ADR 0045](docs/decisions/0045-mail.md). The transport is the Gmail API, behind `Mailer`, with a file outbox. Which mailbox sends is per site, with an install mailer as the fallback. The fallback is not built.

### Multisite, install and backups

[ADR 0046](docs/decisions/0046-multisite-install-and-backups.md). One install, many sites, one SQLite file each, plus `install.db`. Backups copy the install and every site, with checksums. skewstone.com is still its own install. That is unfinished work, not a live rule.

### Content model

[ADR 0047](docs/decisions/0047-content-model.md). Versioned blocks, Zod props, JSON rich text, page types as data. Custom CSS is sanitised and prefixed. The right follows edit, not an admin-only gate.

### Plugins

[ADR 0048](docs/decisions/0048-plugins.md). A manifest, templates, CSS and assets. No server-side package code. Official packages are signed. No public marketplace. The `site/` layer was never built and is retired.

### Demo

[ADR 0049](docs/decisions/0049-demo.md). One sandbox per visitor. Reset touches that copy only. The agent door answers only on the configured private host, and a token names its sandbox.

### Liquid glass

[ADR 0050](docs/decisions/0050-liquid-glass.md). Vendored. One builder showcase page. On a published site, a per-site toggle, hooks in the markup, one injected runtime. Off is byte-identical.

### Stack and dependencies

[ADR 0051](docs/decisions/0051-stack-and-dependencies.md). Nuxt 4, SQLite, a jobs table. First-party Vue editor. No Gissen, Page Composer or Puck. Named tracking, with a raw head snippet only when custom code is turned on. Sign in with xAI is off unless the flag is set.

### Delivery

[ADR 0040](https://github.com/unkn0wn1/skewstone/pull/290) (Proposed). CI on GitHub-hosted runners is the gate. Husky runs the same checks and is not the gate by itself. An accepted ADR names the test that keeps it, or says why no test can. Content installs are upgraded, not rebuilt from empty. Migrations stay readable by the previous release. Staging and the upgrade script are not built. Gates attach to the twelve live records only. The count is in the review.
