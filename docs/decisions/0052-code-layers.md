# 0052: Code layers

- **Status:** Proposed
- **Date:** 2026-12-15
- **Amends:** [0042](0042-one-core-and-ai-parity.md) (one file per operation, the repos layer, ESLint as the boundary tool)

The order of the rest of the work stays the [PR plan](https://github.com/unkn0wn1/skewstone/blob/branch/architecture-review-core-layer-2031/docs/reviews/2026-12-architecture-review.md#pr-plan) on PR #287. This record adds the layers and the checks. It does not move the other operations.

## Today

Counted on `main` at `3ea5082`.

`invoke()` is `server/services/agent/operations.ts` (the legacy body now starts after the delegation at line 2220). It branches for the GUI, for chat and for a token, and the legacy path calls no `authorise()`. There are 170 operations in two registries: `operations.ts` (2,280 lines, 71 operations) and `admin-operations.ts` (1,328 lines, 92 operations), plus 4 chat-only and 3 GUI-only operations, and 103 `gui()` runners in eight `gui-*.ts` files that each call `can()`.

`server/api` has 168 handlers. 131 are thin `invoke` calls (19 of them still declare a local Zod object). 13 hold logic: media PATCH, media and plugin multipart, pages bin remap, unpublish `redirectTo`, four AI session and status handlers, auth me, demo reset and status, and the MCP route framing. 28 are transport-only. Five handlers import `server/db` or drizzle. Three of those are schema enums only. `auth/me` and `demo/reset` query.

`can(` appears 129 times in 73 files: services 78, pages 16, components 15, operations 10, `app/utils` 6. `isOperator` appears 140 times in 43 files. There are 18 raw role comparisons, mostly in `users.ts`.

There is no repo layer. 77 service files import drizzle or the schema. So do 9 scripts, 3 operations files (`chat-ops.ts` queries) and 5 API files.

Components and pages call `api()` (`app/utils/api.ts`) directly. No component uses `$fetch`. Rules live in `useSitePartEditor`, `AppShell`, `EditorWorkspace`, `InspectorPanel`, `PageActions`, `MediaItemPanel`, `SettingsNav`, 12 pages, and `app/utils` `page-actions`, `plugin-actions`, `area-visibility` and `settings-areas`.

There was no ESLint, Prettier, Husky or lint-staged. Nitro auto-import was on. No server util was used bare. `defineEventHandler`, `defineNitroPlugin` and `useStorage` were bare in 15 files.

`editSitePart()` in `server/services/site-parts.ts` still calls `can()` for kit, script and test callers that bypass `invoke()`. That goes when those callers move onto `invoke()` (0042 plan PRs 19 and 20).

## Target

Imports go one way: client, then a composable, then `api()` over HTTP, then transport, then `invoke`, then policy and the operation, then a domain service, then a repo, then the database. Shared code may be imported by anything and imports nothing from `server/` or `app/`.

1. **Transport** (`server/api/*`, `server/routes/*`; target `server/adapters/{rest,mcp,chat}/`). This layer reads the session, builds the principal and calls `invoke()`. It has no business logic, no schemas for business fields (the operation's schema is the one schema), no service imports and no DB. 0042's target is one REST router generated from the registry, which deletes per-op handlers. Until then each handler is a one-line invoke call. Transport-only endpoints (sign-in, file streams, OAuth callbacks, assistant stream, health, previews) stay hand-written and call services through a named allowlist. MCP calls the same `invoke()` in process.
2. **invoke() and the registry** (`server/services/ops/`). This is the only importer of operation modules, apart from tests. The legacy `invoke()` stays the only front door and delegates a migrated operation.
3. **Operations** (`server/services/ops/<area>/<op_name>.ts`, one file per operation). Each operation is declared with `defineOperation({ name, input, right, reversibility, audit, execute })`. The type makes every field required, so a missing field fails typecheck. `right` is declared data that the policy reads: a ladder rung, `self`, or `public`, plus optional target rules from the closed list in 0042. An operation never reads a role or the operator flag and never calls `can()`.
4. **Policy** (`server/services/policy/`). `authorise(principal, op, input)` and `capabilities()`. This is the only module that may call `can`, `atLeast` or `effectiveRole`, compare roles, or read `isOperator`. `ACTIONS` in `shared/roles.ts` stays as data.
5. **Domain services** (`server/services/<domain>/`). Data rules shared by several operations, for example `applyPageOps`. They have no permission checks and no HTTP.
6. **Repos** (`server/repos/`, not auto-imported). The only layer outside `server/db` that imports drizzle-orm, the schema tables or the db client. Queries only, with no business rules. Operations and services may call repos. Transport, client and shared may not. Don't write pass-through repos for code you aren't migrating. Schema enums used by transport or the client move to `shared/`.
7. **Client.** Components and pages do display only. Data and actions go through a composable (`app/composables/use*.ts`), which wraps the shared `api()` client and holds UI state only. Client code never imports from `server/`. Components and pages never call `api()`, `$fetch`, `useFetch` or `fetch` directly, and never call `can()` or read `isOperator`. They show controls from server-sent `capabilities` and item `affordances` (0042).

Nitro does not auto-import `server/utils`. Helpers such as `defineEventHandler` are imported by name, so a database import is a line a reader can see.

**Enforced by.** `boundaries/element-types`, `no-restricted-imports`, `no-restricted-syntax`, `max-lines`, `max-lines-per-function` and `complexity` in `eslint.config.mjs`. `tests/architecture/registry.test.ts` checks every new-registry entry for name, input, right, reversibility and audit, and refuses `none` on site data. `tests/architecture/edit-site-part.test.ts` is the behaviour of the exemplar. `tests/api-v1-thin-adapters.test.ts` checks that a handler outside the allowlist calls `invoke()`. The `lint` job in `.github/workflows/ci.yml` runs `npm run lint` and `npm run lint:suppressions`. A new violation fails lint. `eslint-suppressions.json` fails CI if it is out of date or a rule's count grew. Husky runs the same lint on staged files, and the same typecheck and unit tests as CI, on push.

## Exemplar

`edit_site_part` is the operation to copy. No page edit that calls `applyPageOps` has a GUI caller: the editor saves through `apply_page_ops`, which stays GUI-only (ADR 0033). `edit_site_part` is the builder's whole-draft save for a menu, header, footer or banner. It has a GUI caller, a draft inverse and an audit row. The draft pipeline is `server/services/site-parts/draft.ts`, not `applyPageOps`.

The handler, the operation, the repo, the composable and the page are the five files. Policy is `server/services/policy/authorise.ts`. None of them has a boundary suppression. The composable is over the 80-line function cap, and that one row is in `eslint-suppressions.json`.

The schema is one snake_case object. A token and the builder send `base_revision`, `ops` and `reason`. Reason is required. The editor fills it from the action, for example "Saved header in the site-part editor". An autosave says "Autosaved". The legacy registry entry points at that schema. MCP and REST advertise it.

`editSitePart()` in `server/services/site-parts.ts` still checks `can()` for callers that do not go through `invoke()` (kits, scripts, tests). The operation does not. New code calls `invoke()`.

## Follow-ups

Lowest risk first. Each one is a single change. The 0042 plan numbers are the plan on PR #287.

1. Move the schema enums that transport or the client import into `shared/`. Three handlers. No behaviour change.
2. Delete the local Zod objects on the 19 handlers that already only call `invoke()`.
3. Move each remaining `api()` call in a page or component into a composable, one screen per change, reads first.
4. Replace each remaining client `can()` and `isOperator` with server-sent capabilities, one screen per change.
5. Migrate the next site-data write the same way as `edit_site_part`, one operation per change. Menus, brand and media before page OT.
6. 0042 plan PR 3 (the role matrix) and plan PR 4 (`authorise()` on every operation still on the legacy path). The pre-push hook names `tests/architecture/role-matrix.test.ts`.
7. 0042 plan PR 5 for whatever boundary debt these rules do not already cover, once the suppression counts are the only debt.
8. 0042 plan PR 8: the generated REST router deletes the per-operation handlers.
9. 0042 plan PRs 19 and 20 last: kit apply, jobs, install and seed, which skip `invoke()` today.

## Amendment, 16 December 2026: a read is an operation kind

Spencer, 16 December 2026. A read is an operation kind, not a reversibility value.

`DefinedOperation` is a union on `effect`. `effect: 'write'` keeps the three reversibility variants: undo (draft or snapshot, with an undo function), soft delete, or none with a reason. `effect: 'read'` has no `reversibility` and no `undo`. Declaring either fails typecheck. A missing field still fails typecheck.

`invokeDefined` lets a read-only token call a read and counts that call as a read. A write is unchanged. The front door's snapshot wrapper never wraps a read. A read in this registry has legacy level `read`. A write does not.
