# Plan: multisite leftovers

**Status:** done.
**Date:** 19 Dec 2026.
**Slug:** `multisite-leftovers`.

Multisite is the only mode (PRs #416, #419, #420, #421, #422, #423). Every site lives at `<data>/sites/<id>/site.db`. `SITEBUILDER_DB_PATH` stays as the data-root hint and the pre-move path. This pass cleans what that left behind.

## Do

1. `scripts/republish.ts` opens `install.db`, resolves a site by slug or id (or every active site with `--all`), and re-renders through the site pool and `v2SitePaths`. Usage text and `docs/16-operations.md` match that.
2. Fix user-facing wording in `docs/`, `docs-site/guide/`, `deploy/`, `scripts/` and `README` that still treats `sitebuilder.db` as the live site. Do not remove `SITEBUILDER_DB_PATH`.
3. Roles tables agree with `shared/roles.ts`: Share preview is publishers and up, publishers edit site-part content (`sitePart.content`), designers write section CSS (`block.css`).
4. Private ops repo: comments and README only, on branch `multisite-leftovers`. No value a running server reads changes.

## Leave

Historical plans and ADRs that record the layout as it was. Scratch scripts that write a throwaway `sitebuilder.db` for a kit snapshot (`scripts/publish-kit.ts`, `scripts/showcase/`). Import of a classic copy (`scripts/site.ts`).
