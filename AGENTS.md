# Agent notes

## Code layers: copy these patterns

[ADR 0052](docs/decisions/0052-code-layers.md). The example is `edit_site_part`.

- Handler: `server/api/v1/[...].ts` (the generated door serves `POST /api/v1/site-parts/{id}/ops`)
- Operation: `server/services/ops/site-parts/edit_site_part.ts`
- Repo: `server/repos/site-parts.ts`
- Composable: `app/composables/useSitePartEditor.ts`
- Page: `app/pages/site-parts/[id].vue`
- Policy: `server/services/policy/authorise.ts`

- Transport reads the session, builds the principal and calls `invoke()`. No business logic, no business schema, no service import, no database.
- `invoke()` in `server/services/agent/operations.ts` is the only front door. A migrated operation runs through `server/services/ops/`.
- One file per operation, declared with `defineOperation`. An operation never reads a role or `isOperator` and never calls `can()`.
- Only `server/services/policy/` may call `can`, `atLeast` or `effectiveRole`, compare roles, or read `isOperator`.
- Domain services have no permission checks and no HTTP.
- Only `server/repos/` and `server/db/` import drizzle-orm, the schema or the db client.
- A composable calls `api()`. A page or component does not call `api()`, `$fetch`, `useFetch` or `fetch`, and does not call `can()` or read `isOperator`. Controls come from `capabilities` and `affordances`.
- Shared code imports nothing from `server/` or `app/`.

Never use `--no-verify`. Fix the code, never add a suppression. `eslint-suppressions.json` may only shrink.
