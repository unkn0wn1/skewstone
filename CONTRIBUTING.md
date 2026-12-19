# Contributing

Skewstone is MIT licensed. Contributions are MIT as well. See [LICENSE](LICENSE) and the [code of conduct](CODE_OF_CONDUCT.md).

The repository is `unkn0wn1/skewstone`. The npm package name and some environment variables still say `sitebuilder`.

Start here. Issues labelled `good first issue` are a good place to begin.

## Small changes

A typo, a broken docs link, or a one-file bug fix:

1. Make the change.
2. If behaviour changes, add or adjust a test.
3. If users, operators or plugin authors would notice, add a changelog note (below).
4. Open a pull request and wait for CI.

No ADR. No plan. Docs-only fixes skip the test and the changelog note.

## When you need an ADR or a plan

Write an ADR in `docs/decisions/`, or a short plan in `docs/plans/`, before the code when the change:

- adds or changes a data model (tables, migrations, stored JSON)
- changes who may do what (roles, permissions, tokens)
- adds a public surface (HTTP route, MCP tool, plugin API, CLI flag)

If you are unsure, open an issue and ask. Do not quietly contradict an accepted ADR.

## Setup

CI uses Node 24 ([`.nvmrc`](.nvmrc)). Node 22.22.3 or a later 22.x also runs the app.

```bash
npm ci
SEED_ADMIN_PASSWORD='choose-a-local-password' npm run seed
npm run dev
```

`npm ci` installs from the lockfile and turns on the git hooks. `npm run seed` creates the first site under `.data/sites/<id>/`, with admin `admin@example.org`. If you omit `SEED_ADMIN_PASSWORD`, seed prints a one-off password. Change it after you sign in.

The builder is at [http://localhost:3000](http://localhost:3000). Another port: `PORT=3437 npm run dev`.

Self-host installs pull `ghcr.io/unkn0wn1/skewstone:<version>`. To run Compose from a checkout, build locally (about 3 GB of RAM, or swap):

```bash
SITEBUILDER_IMAGE=sitebuilder:local docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.build.yml up -d --build
```

`deploy/quickstart.sh --build` does the same for a VPS-style install.

Useful checks while you work:

```bash
npm test              # unit tests
npm run typecheck
npm run lint
npm run test:api      # builds, then HTTP tests
```

## Code layers

Most of the tree is still being moved onto these layers. New code follows them. Match the file you are editing.

In plain words:

- A page or component only displays. Data and actions go through a composable in `app/composables/`.
- The composable calls `api()`. The page does not call `api()`, `$fetch`, `useFetch` or `fetch`.
- An HTTP handler reads the session and calls `invoke()`. Many routes now go through the generated door in `server/api/v1/[...].ts`.
- `invoke()` is the only front door. An operation lives in one file under `server/services/ops/` and does not check roles.
- Only `server/services/policy/` may call `can()` or read `isOperator`.
- Only `server/repos/` and `server/db/` talk to SQLite.
- Shared code in `shared/` imports nothing from `server/` or `app/`.

The short rules for agents are in [AGENTS.md](AGENTS.md). The full record is [ADR 0052](docs/decisions/0052-code-layers.md). The worked example is `edit_site_part`: [`server/services/ops/site-parts/edit_site_part.ts`](server/services/ops/site-parts/edit_site_part.ts), [`server/repos/site-parts.ts`](server/repos/site-parts.ts), [`app/composables/useSitePartEditor.ts`](app/composables/useSitePartEditor.ts), [`app/pages/site-parts/[id].vue`](app/pages/site-parts/[id].vue).

## Checks

Do not pass `--no-verify`. Fix the code. `eslint-suppressions.json` may only shrink.

| When | What runs | How long |
| --- | --- | --- |
| `git commit` | ESLint on staged `.ts` and `.vue` files | a few seconds |
| `git push` | `npm run typecheck`, then `npm test` | typecheck about 4 minutes, unit tests about 7 minutes |
| pull request | lint, typecheck, unit tests, API tests, e2e, docs site, published-site quality | often 10–15 minutes |

A push that only deletes a branch skips the pre-push suite. `npm install` or `npm ci` is what installs the hooks. A fresh clone with no install runs none.

`npm test` includes golden fixtures. Do not regenerate them to hide a renderer change.

Playwright does not start a server. CI builds, seeds, and runs the suite. To run it yourself, follow the e2e job in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). Specs that need a page create one with `tests/e2e/owned-page.ts` and open it by id.

## Changelog notes

A change users, operators or plugin authors would notice gets one file: `changes/unreleased/<slug>.md`. One bullet, same shape as [CHANGELOG.md](CHANGELOG.md):

```markdown
- **Title.** What changed.
```

Leave `CHANGELOG.md` alone. A release folds the folder in ([docs/releasing.md](docs/releasing.md)). Docs-only and test-only changes do not need a note.

## Pull requests

Keep commits small and about one change. Open a pull request to `main`. Fill in the template. CI must be green. Do not force-push `main`.

## Secrets

Do not put secrets in git, issues, or logs. That includes API keys, tokens, `SITEBUILDER_SECRET_KEY`, and backup encryption keys.

The public demo password is printed on the marketing page on purpose. Do not reuse it anywhere else.

## Official plugins

Only maintainers sign official plugins. You do not need the signing key to open a pull request.
