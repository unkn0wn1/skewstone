# Plan: re-render published sites after an upgrade, and record last publish time

Slug: `rerender-after-upgrade`. Size M. Dev-server port if needed: 3103.

## Problem

1. Published sites are static files rendered at publish time (`server/services/publish.ts`, `release.ts`,
   `render.ts`). When an install upgrades, fixes in rendering, CSS or bundled scripts reach a site only when someone
   next publishes it. An owner who upgrades for a fix sees no change.
2. `sites.last_published_at` in `install.db` (`server/db/install-migrations.ts:32`) is never written, so nothing can
   show when a site was last published (the planned global Sites list needs it).

## Scope

- On start, compare the running app version (`package.json` version plus, if available, the build commit; find how the
  app reports its version, for example in `system` status) with the version each site's live release was rendered
  with. If they differ and the site has a live release, queue one rebuild of that site through the existing `jobs`
  table (`server/services/jobs.ts`). Find the existing "republish everything" or rebuild path (search `rebuild`,
  `republish`, `renderAll`) and reuse it; it must produce a new release exactly like a publish of unchanged content,
  so rollback still works.
- Record the rendered-with version on each release (or per site), so the check is idempotent: starting twice queues
  nothing the second time, and a failed rebuild is retried on the next start but does not loop.
- Do not change content: no draft becomes live. Only live pages are re-rendered.
- Write the audit entry the code base uses for system actions (search the audit service) so the rebuild is visible.
- Write `sites.last_published_at` whenever a site's release goes live (publish, publish now, rollback counts as a
  publish too; decide and document). Data access goes through `server/repos/` only.
- Respect demo mode: the golden and sandboxes must not all rebuild at start; check `demo-golden.ts` and
  `demo-sandbox.ts` and skip or handle them deliberately.
- Multisite: the install may have many sites (`server/services/multisite/`). Queue one job per site, and do not block
  start-up.

## Docs

`docs/16-operations.md` (upgrade section), `docs-site/guide/` upgrade or VPS page: say that the first start after an
upgrade re-renders every live site in the background, and how to see it finished.

## Tests

- A start with a changed version queues one rebuild per site with a live release; a second start queues none.
- The rebuilt release has the same pages and the new version stamp; drafts stay drafts.
- `last_published_at` is set after publish and after rollback.

## Decisions

- The rendered-with stamp lives on the release manifest (`renderedWith`). Publish and a full re-render stamp the version the job was given, or the version that runs the job. A rollback copies the target release's stamp, because those files were not rendered again. The next start re-renders when that stamp differs, using the live page versions the rollback restored.
- The version is `package.json`, plus `+` and a 7–40 hex commit from `SITEBUILDER_BUILD_COMMIT` or `git rev-parse HEAD`. A commit variable that is set but not a sha is ignored, and git is not consulted. System status still reports `npm_package_version`; that is a separate gap.
- `last_published_at` is written whenever any release becomes live: a publish, a rebuild, a page or part taken offline, and a rollback. A rollback counts as a publish.
- The public demo does not queue these jobs. The golden snapshot and visitor sandboxes stay as copied.
- The worker queues the jobs once, on its first tick, after the database is open. It does not wait for the renders, and it does not queue again until the next start. `SITEBUILDER_WORKER=0` queues nothing.
- The audit row is the existing system action `site.rebuilt`, with reason `upgrade`, written when the job runs.
