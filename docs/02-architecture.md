# Architecture

Draft, with the v1 shape decided. The general shape is borrowed from the research and from tools like Puck and Drupal Canvas. The detail lives in [13-data-model.md](13-data-model.md), [14-api.md](14-api.md), [15-security.md](15-security.md), [16-operations.md](16-operations.md) and the [decision records](decisions/).

## Overview

Skewstone is an AI-first CMS. Agents drive most work over MCP and the agent REST API; the builder GUI is secondary, mainly for checking visuals. There are two sides:

1. **The product** (private, behind a login or an agent token): one middle tier of operations, plus thin adapters (MCP, agent REST, builder `/api/v1`, builder chat, GUI). Staff and agents use it.
2. **The public site**: plain static HTML on nginx, usually behind Cloudflare (recommended) or Caddy. Visitors only ever touch this.

The product produces the public site. If the builder is down, the public site keeps running.

```mermaid
flowchart LR
  subgraph Product["Product (private)"]
    MCP["MCP / agent REST"]
    Chat["Builder chat"]
    GUI["Builder GUI<br/>(Nuxt: editor, preview,<br/>publish history, settings)"]
    Invoke["invoke(ctx, principal, name, raw)<br/>Zod + policy + undo"]
    DB[("Content store<br/>SQLite")]
    Jobs["Job worker<br/>(jobs table)"]
    Media[("Media store<br/>originals + renditions")]
    Blocks["Block library<br/>(Vue + Zod schemas)<br/>+ brand pack"]
    Gen["Renderer<br/>(compiled render bundle,<br/>changed pages only)"]
    Advisor["Speed advisor<br/>(Lighthouse / Unlighthouse)"]
  end

  LLM["AI model provider<br/>(bring your own key)"]

  subgraph Public["Public site"]
    Nginx["nginx<br/>(static HTML)"]
    Edge["Cloudflare or Caddy<br/>(recommended)"]
  end

  Visitor(("Visitor"))

  MCP --> Invoke
  Chat --> Invoke
  GUI --> Invoke
  Chat <--> LLM
  Invoke <--> DB
  Invoke <--> Media
  Invoke -- "validate against" --> Blocks
  Invoke -- "queue jobs" --> Jobs
  Jobs -- "publish" --> Gen
  Gen -- "uses" --> Blocks
  Gen -- "atomic deploy" --> Nginx
  Jobs -- "purge by cache tag when configured" --> Edge
  Advisor -- "audits preview" --> Invoke
  Visitor --> Edge --> Nginx
```

## One middle tier

All business logic for registry ops lives in **`invoke(ctx, principal, name, raw)`** (`server/services/agent/operations.ts`). It validates input, applies token deny rules and rate limits when the principal is a token, runs the handler, and records undo for mutating ops ([ADR 0029](decisions/0029-every-write-undoable.md)). Policy lives in `server/services/policy/` ([ADR 0052](decisions/0052-code-layers.md)). A migrated operation calls `authorise()` there. Other operations still check access in the service.

Adapters are thin:

| Adapter | How it reaches the core |
| --- | --- |
| Agent MCP and agent REST | Bearer token → `invoke` |
| Builder `/api/v1` (most routes) | Session → `guiPrincipal` → `invoke` |
| Builder chat | Session → `chatPrincipal` → `invoke` |

Permanent HTTP exceptions (auth, binary upload/stream, OAuth callbacks, AI SSE) are listed in `server/api/v1/ALLOWLIST.md` and enforced by `tests/api-v1-thin-adapters.test.ts`. Access is the only rule for people and AI ([ADR 0005](decisions/0005-rollback-and-approval.md)): there is no separate AI rulebook.

## Components

### Builder GUI (Nuxt app)

Secondary surface: setup wizard, page list, block editor, live preview with device widths, a contextual AI panel on some screens, publish history and settings. Vue 3 with Tailwind. See [04-gui.md](04-gui.md).

### Block library and brand pack

Each block is a Vue single-file component plus a Zod schema for its props. The brand pack locks design tokens, fonts, logo, menus and allowed templates and blocks. See [03-block-model.md](03-block-model.md) and [06-setup-wizard.md](06-setup-wizard.md).

The same block components render the editor preview and the published static page. Content goes through validated blocks and page types; the public output is static HTML.

### Chat agent and MCP

The in-app assistant is scoped to one task and one target ([ADR 0012](decisions/0012-ai-panel-screens-v1.md)). An agent token has the owner's tools over MCP and agent REST. Every tool call goes through `invoke` with the same validation and access checks as the GUI. See [07-ai-agent.md](07-ai-agent.md), [agent-gateway.md](agent-gateway.md) and [ADR 0005](decisions/0005-rollback-and-approval.md).

### Nitro `/api/v1`

Thin HTTP routes over registry ops (except the allowlisted permanent HTTP surface). Validates nothing beyond what `invoke` and the op's Zod input already require. The contract is in [14-api.md](14-api.md).

### Content store

SQLite only in v1, through Drizzle, written so Postgres can be added later ([ADR 0009](decisions/0009-sqlite-drizzle-and-jobs.md)). Multisite is the default ([ADR 0021](decisions/0021-multisite.md)). `install.db` holds people, sessions, memberships and tokens. Each site has its own database at `<data>/sites/<id>/site.db`. A single-site install is that with one site. Pages are JSON documents with versions; edits are operations in an edit log, which gives per-change undo and safe concurrent editing. Mutating registry ops also write the site `changes` log for draft / snapshot / exempt undo ([ADR 0029](decisions/0029-every-write-undoable.md)). See [13-data-model.md](13-data-model.md).

### Job worker

A `jobs` table and one worker loop inside the builder process: publishing, image renditions, checks, email, cache purge, backups and scheduled work. Retries, leases and a visible error. No queue service ([ADR 0009](decisions/0009-sqlite-drizzle-and-jobs.md), [16-operations.md](16-operations.md#background-jobs)).

### Media store

Original uploads plus renditions made at upload time (several widths, AVIF and WebP), on local disk in a shared, append-only folder outside the release folders ([ADR 0013](decisions/0013-renditions-at-upload.md)). See [05-image-pipeline.md](05-image-pipeline.md).

### Static generator

Blocks, theme and the site's own layer are **compiled once** into a render bundle (at install, upgrade, theme or token change). Each publish then **renders only the affected pages** to HTML with Vue's server renderer, into a new release folder (a hard-link copy of the last one), and switches a symlink. A dependency map decides which pages are affected. Each release has a manifest of exactly which versions it contains. See [ADR 0004](decisions/0004-incremental-publish.md) and [ADR 0005](decisions/0005-rollback-and-approval.md).

### nginx and edge

nginx serves the static files. The public and builder servers listen on port 80. The shipped config does not terminate TLS, does not check a client certificate, and has no IP allow list. Cloudflare in front is recommended (edge cache, TLS, purge by cache tag when configured); Caddy is supported for automatic HTTPS without Cloudflare. See [08-hosting.md](08-hosting.md) and [docs-site/guide/vps.md](../docs-site/guide/vps.md).

### Speed advisor

Runs Lighthouse (headless Chromium, as a job) against the preview before publishing and shows plain-English hints. The budgets are the same ones CI enforces ([17-testing-and-budgets.md](17-testing-and-budgets.md)). A scheduled Unlighthouse scan covers the whole live site.

## Main flows

### Create a page with an agent (usual path)

1. Connect ChatGPT, Claude or Grok over MCP with a token for a person who may edit pages.
2. Ask for a page. The agent builds a draft through tool calls (`create_page` / edits), validates blocks and page type, then can `publish_change` if that person's role allows it.
3. Optionally open the builder to check visuals, or ask the agent to adjust and publish again.
4. A publish job renders the affected pages, switches the release, and purges Cloudflare by tag when configured. Page is live in seconds.

### Roll back

- **One change:** `undo_change` (or admin `admin_undo_change`) restores prior state and re-authorizes as the original op ([ADR 0029](decisions/0029-every-write-undoable.md)).
- **One page version:** pick an earlier version, restore it as the draft, publish it.
- **Whole site (emergency):** an admin switches back to an earlier release. The database pointers are reset to that release's manifest in the same step. Logged ([ADR 0005](decisions/0005-rollback-and-approval.md)).

## Suggested code layout

Start flat and only split when it hurts:

```
app/                  Builder UI
server/               Nitro API, database, services, job worker
shared/               Types, block schemas and rules shared by app and server
layers/blocks/        (later) block library as a Nuxt layer
layers/renderer/      (later) public site renderer as a Nuxt layer
site/                 The organisation's own blocks and themes (ADR 0006), not part of core
```

Nuxt layers let the block library and renderer be reused by the public site build without a separate package setup. If they need publishing to npm on their own later, they can move to `packages/`.

## Decided

- SQLite only in v1 ([ADR 0009](decisions/0009-sqlite-drizzle-and-jobs.md)).
- Publishing uses a compiled render bundle and renders changed pages only ([ADR 0004](decisions/0004-incremental-publish.md)).
- Multisite is the default ([ADR 0021](decisions/0021-multisite.md)). One install hosts many sites. `install.db` holds people, sessions, memberships and tokens. Each site has `<data>/sites/<id>/site.db`, and one `SiteRuntime` per site (paths, database handle, block registry and plugins). A single-site install is that with one site. Requests pick their site from the path (`/s/<slug>`, `/api/v1/s/<slug>`, `/agent/s/<slug>`). With one site, the plain paths are that site. `SITEBUILDER_MULTISITE` is ignored. See [16-operations.md](16-operations.md#multisite).
- The builder runs on the same server as nginx, as a separate container. Cloudflare Access is recommended when using Cloudflare; optional two-factor and Caddy cover installs without Access ([ADR 0007](decisions/0007-single-site-install.md)).

## Open questions

- None at this level for v1. See [open-questions.md](open-questions.md).
