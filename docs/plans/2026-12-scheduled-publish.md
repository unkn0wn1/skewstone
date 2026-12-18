# Plan: scheduled publish and unpublish

**Status:** approved with the review decisions below. This file is the copy in the first pull request.
**Date:** 19 Dec 2026.
**Slug:** `scheduled-publish`. **Size:** L, split into two pull requests below.
**Dev-server port:** PR 1 uses 3109. PR 2 uses 3110. Never 3000.
**Repo:** `/www/skewstone`. This is `docs/plans/2026-12-scheduled-publish.md`.

Decided already, and not reopened here: there is no approval step. A publisher can publish what they can edit. Review is a draft, a hidden preview link, and rollback. Every user-facing action exists in the builder and in MCP. Multisite is the only mode: one install, many sites, each site its own database, and the worker drains every active site.

Review decisions, folded in:

1. The migration is the next free number, `0020_schedules.sql`. `0019_people_stub.sql` is already on main. Rebase onto `origin/main` before the final push and renumber if another branch took `0020`.
2. A page inside the scheduler's one open content change publishes that whole change (`publishOwnedChangeOr`), the same as the Publish button.
3. The site zone defaults to UTC. The schedule control shows the zone name.
4. A person who loses access: the schedule skips with `no_longer_allowed`. Access is the same rule sign-in uses (`actorFor` / `principalOnSite`: active identity, and an active membership or the operator flag). A removed membership still stores the old role, and that is not enough. A schedule with `token_id` set does not outlive that token. Revoking the token cancels its pending schedules in the same flow (status `cancelled`, result reason `token_revoked`, audited). At fire time a revoked or missing token skips with `token_revoked`. An expired token skips with `token_expired`. A token that can no longer publish or unpublish the page the way MCP `invoke()` would (read-only, a deny rule, or pinned to other sites) skips with `no_longer_allowed`. A paused token, or the pause-all switch, defers 15 minutes and does not count an attempt. A session-created schedule ignores tokens. Install.db and each site file are different SQLite files, so the revoke and the cancels are sequential transactions, and the fire-time skip is the backstop.
5. The daily backup is queued install-wide on the lowest-id active site, not on a fixed site.
6. Edits to `render.ts`, `publish.ts`, `settings.ts` and `shared/page.ts` stay minimal. Those files are shared with other branches.

## Problem

A publisher cannot make a page go live, or come down, at a chosen time.

1. The roadmap item is still open. `docs/10-essentials.md:83` lists "Scheduled publish" as nice, on the page editor. `docs/09-roadmap.md:82` still has it under Later. `docs/decisions/0009-sqlite-drizzle-and-jobs.md:16` already says a scheduled publish is a job with a future `run_at`. Nothing inserts one.
2. The publish path cannot be reused by setting `run_at` in the future. `queuePublish` (`server/services/reviews.ts:154-178`) enqueues the job and sets the target to `approved` in the same transaction. `canPublish` (`shared/workflow.ts:36-38`) is false for `approved`. A save while `approved` throws (`server/services/pages.ts:232`). Scheduling by calling `queuePublish` now would lock the page until the clock catches up.
3. The worker already claims a queued job only when `run_at` is due (`server/services/jobs.ts:53-67`), once a second, for the process site and then every other active site (`server/plugins/02.worker.ts:61-81`, `server/services/site-pool.ts:87-91`). A future job does not need a second queue. ADR 0051 forbids one.
4. A site has no time zone. `sites` stores `default_locale` and a settings JSON blob (`server/db/schema.ts:15-21`). `siteSettingsSchema` (`shared/settings.ts:137-203`) has no zone. `docs/13-data-model.md:9` says timestamps are UTC and the GUI shows them in the viewer's zone. "Tuesday at 9:00" has no site meaning, and a later nightly listing rebuild would not know when night is.
5. Publish and unpublish are immediate, and they are different jobs. Publish seals the current draft and queues `{ reviewId }` (`server/services/publish-now.ts:36-58`, `server/services/reviews.ts:144-181`). Unpublish queues `{ unpublishPageId, redirectTo }` and also sets `approved` (`server/services/publish.ts:335-345`). Rollback points the site at an older release and rewrites published pointers (`server/services/publish.ts:352-430`). None of these store a future intent.
6. MCP can publish now (`publish_page`, `server/services/agent/operations.ts:1465-1491`) and take a page offline now (`unpublish_page`, `server/services/agent/admin-operations.ts:1080-1084`). It cannot schedule either. The page editor's Publish button (`app/components/editor/EditorWorkspace.vue:163-165`) and Take offline button (`app/components/editor/PageActions.vue:19`) are the same two actions.

Page lists that drop expired pins and past events are not in the tree. This plan does not build them. It leaves a scheduler a nightly rebuild can reuse.

## Scope

- One pending **publish** schedule and one pending **unpublish** schedule on a page. Each stores a UTC instant and fires through the same publish or unpublish path as the buttons.
- The page stays editable until the schedule fires. Nothing is sealed at schedule time.
- Builder controls on the page editor, and MCP tools for the same four actions: schedule publish, schedule unpublish, cancel, list.
- A site IANA time zone, default `UTC`, edited where the other site settings are edited.
- The worker hook a later per-site nightly job will use: a future `run_at`, the existing per-site drain, the site zone, and a defer that does not burn attempts.

## Out of scope

- Scheduling a brand, a page type, a site part, a whole change, or a whole site. `publish_change` stays "now".
- An approval step, a second publish right, or a sign-off on the schedule.
- The nightly page-list rebuild itself. No `rebuild_listings` kind, no pin or event fields, no repeat column.
- Moving `publishPage` / `unpublishPage` onto `defineOperation`. They still call `can()` (`server/services/publish-now.ts:32-34`, `server/services/publish.ts:307`). This work does not add another `can()` and does not delete those.
- Changing rollback, preview links, or the publish lane's one-at-a-time rule.
- A missed-window expiry. A late worker still fires the schedule. See conflicts.

## Design

### Data model and migration

New table `schedules` in the **site** database (the same file as `pages` and `jobs`). Not `install.db`.

| Column | Notes |
| --- | --- |
| `id` | `sch_` via `shared/ids.ts` |
| `site_id` | |
| `kind` | `publish_page` or `unpublish_page` |
| `page_id` | Required for these two kinds. Nullable so a later site-wide `rebuild_listings` row can omit it. |
| `run_at` | ISO UTC instant. The wall clock is not stored. |
| `status` | `scheduled`, `done`, `skipped`, `failed`, `cancelled`, `replaced` |
| `job_id` | The wake-up job. Nullable only after a failed insert, which should not happen. |
| `created_by` | The person's user id |
| `token_id` | Set when a token scheduled it. Null for a session. |
| `note` | Optional, same 1000-character cap as a publish note |
| `override_reason` | Optional. Used only if checks still fail at fire time. |
| `redirect_to` | Unpublish only. Same 300-character cap as `unpublish_page`. |
| `draft_revision` | The page's `draft_revision` when the schedule was saved. Display only. Nullable with `page_id`. |
| `result` | JSON. Why it skipped or failed, and the publish id when it fired. |
| `created_at`, `finished_at` | ISO UTC |

Partial unique index on `(site_id, page_id, kind)` where `status = 'scheduled'`. One pending publish and one pending unpublish per page. Hand-written SQL, next number `server/db/migrations/0020_schedules.sql`, applied by the existing migrator (`server/db/migrate.ts`). No data backfill. Add the Drizzle table in `server/db/schema.ts` to match. Do not put a CHECK on `kind`: `jobs.kind` is plain text (`server/db/migrations/0000_init.sql:101-118`), and a later listing rebuild should add a union member without a table rewrite.

The wake-up is a normal job. New kind `fire_schedule` on the **light** lane (`JOB_KINDS` and `LANE_OF` in `server/db/schema.ts:320` and `server/services/jobs.ts:8-20`). Payload `{ scheduleId }`. `run_at` is the schedule's instant. `created_by` is the person. `maxAttempts` stays 4 for real errors. The light lane is right because the job only decides and then enqueues a `publish` job. It must not sit in the publish lane for days, and it must not do the render itself.

Saving a second publish schedule for the same page marks the old row `replaced` and leaves the old job queued. The handler sees a status other than `scheduled` and returns. It does not publish.

Deleting a page (`binPage`, `server/services/pages.ts:438`) cancels that page's pending schedules in the same transaction. Restoring from the bin does not bring them back.

### Time zone

Add `timezone` to `siteSettingsSchema` and `settingsPatchObject` (`shared/settings.ts`). IANA name, default `UTC`. Reject an unknown zone with `Intl.DateTimeFormat` (an invalid `timeZone` throws). `readSettings` already falls back field by field, so old rows load as `UTC`.

Do not add `timezone` to `renderProjection` (`server/services/settings.ts:85-99`). A zone change must not queue a settings rebuild.

The client sends a wall time with no offset: `YYYY-MM-DDTHH:mm`, meaning that clock time in the **site** zone. The server converts it once, in `shared/zoned-time.ts`, and stores the UTC instant.

- A time in the spring-forward gap does not exist. Reject it. Field `at`.
- A time in the fall-back hour exists twice. Store the earlier instant. The reply includes `at_utc` and `folded: true`.
- Changing the site zone later does not move stored instants. The GUI formats those instants in the zone as it is now, so the label can shift. Say that in the settings help.

`SCHEDULE_MIN_LEAD_MS` is 60 seconds. `SCHEDULE_MAX_LEAD_MS` is 366 days. `PENDING_SCHEDULES_PER_SITE` is 200. All three live in `shared/budgets.ts`. A time in the past, or beyond the cap, is a field error. "Now" is `publish_page` or `unpublish_page`, not a schedule.

### Operations

Four operations, each `defineOperation` in its own file under `server/services/ops/pages/`. Register them in `server/services/ops/registry.ts`. `invoke()` already prefers a defined operation (`server/services/agent/operations.ts:2249-2258`).

The `audit` field on `defineOperation` is not written by the framework (nothing reads `op.audit`). The domain function calls `audit()` itself, with the action below.

| Name | Right | Effect | Audit action |
| --- | --- | --- | --- |
| `schedule_page_publish` | `page.edit` | write, undo snapshot | `schedule.created` (or `schedule.replaced`) |
| `schedule_page_unpublish` | `page.unpublish` | write, undo snapshot | `schedule.created` (or `schedule.replaced`) |
| `cancel_page_schedule` | the right of that row's kind, via `escalate` | write, undo snapshot | `schedule.cancelled` |
| `list_page_schedules` | `page.read` | read | none |

Do not set `publishBudget` on these operations. That flag charges a token when `invoke` succeeds (`server/services/ops/invoke.ts:52-62`, `server/services/ops/define.ts:31-34`). Scheduling is not a publish. The fire path charges, below.

`escalate` on cancel: load the row; if it is an unpublish schedule, return `page.unpublish`; otherwise return null (the declared `page.edit` stands). A missing row returns null and the operation then returns not found. Same pattern as `edit_site_part` (`server/services/ops/site-parts/edit_site_part.ts:29-36`).

Inputs are strict Zod, snake_case, every field described. `reason` on writes, same as the other tools. GUI callers omit `reason` the way `publish_page` does.

`schedule_page_publish` input: `page_id`, `at` (the wall time string), optional `note`, optional `override_reason`, `reason`.
`schedule_page_unpublish` input: `page_id`, `at`, optional `redirect_to`, optional `note`, `reason`.
`cancel_page_schedule` input: `schedule_id`, `reason`.
`list_page_schedules` input: `page_id`.

Refuse at schedule time, before inserting:

- Unknown page, or a page in the bin (`requirePage` already treats `deleted_at` as missing, `server/services/pages.ts:42`).
- Unpublish of a system page, or of a page that is not live. Same messages as `enqueueUnpublish` (`server/services/publish.ts:338-340`).
- Publish of a page with no address (`assertHasAddress`).
- A wall time that fails the lead, the horizon, or the DST gap.
- 200 pending schedules on the site already.
- The page is `approved`. Ask them to wait a moment. Do not queue behind a publish that has already locked this page; the lock lasts seconds, not days.

Do **not** refuse a publish schedule because the draft currently matches live. They may schedule first and edit after. Fire time handles "nothing to publish".

Do **not** run blocking checks at schedule time. The draft can still change. Checks run at fire time, inside the existing publish path.

Replacing a pending schedule of the same kind is success, not an error. The reply includes the new schedule and `replaced_id` when there was one.

### What the worker does at fire time

New handler in `server/services/schedules/fire.ts`, registered from `buildHandlers` (`server/services/worker-handlers.ts:25-46`). Keep `createPublishHandler` untouched. It is already over the function cap.

The handler:

1. Loads the schedule. If the status is not `scheduled`, return `{ skipped: status }`.
2. If `install.db` says this site is not `active`, defer (below). Do not mark the schedule skipped. `activeSites` (`server/services/site-pool.ts:87-91`) already skips archived v2 sites, but the process runtime is drained anyway (`server/plugins/02.worker.ts:65-78`). The handler is the backstop.
3. Reloads the person and their current role. Builds the same principal shape a session uses (no token id, unless we are only reading the token for the budget). Calls the existing publish or unpublish function with that actor:
   - Publish: `publishOwnedChangeOr` (`server/services/agent/changes.ts:209-225`) falling through to `publishPage`. That is what the Publish button calls (`server/services/agent/gui-content.ts:171-175`).
   - Unpublish: `unpublishPage` with the stored redirect and a basis `Scheduled by <user id>.`
4. On success, marks the schedule `done`, stores the job id of the publish it just queued, and audits `schedule.fired`.
5. If `token_id` is set: a missing or revoked token skips with `token_revoked` (the backstop for a revoke that did not reach this site file). An expired token skips with `token_expired`. A paused token, or the pause-all switch, defers 15 minutes and does not count an attempt. After that the token must still be allowed to publish or unpublish this page the way `invoke()` decides for `publish_page` / `unpublish_page`: `usableOn`, draft access, and the deny rules those tools use. Otherwise the schedule skips with `no_longer_allowed`. A session schedule (`token_id` null) ignores tokens and the pause-all switch. Charges `takeCall(ctx, token, 'publish')` (`server/services/agent/limits.ts:50-60`) only after a publish was queued and the token is still active. A session schedule is not counted.

`publishOwnedChangeOr` publishes the caller's one open content change when that change includes this page. Sibling pages in that change go live too. That matches the button. The tool text says so, in the same words as `publish_page`.

Publish budget over the limit: defer, do not fail the schedule and do not count an attempt.

`DeferJob` is a small signal in `server/services/jobs.ts`. `runJobsOnce` catches it, sets the job back to `queued` with `run_at = now + delay`, clears the lease, and does not increment `attempts`. Other errors still go through `failJob`. Use a 30 second delay when this page is `approved` or the publish budget is spent. Use 15 minutes when the site is not active.

These are not deferred. The handler catches them, marks the schedule, completes the job, and audits:

| Situation | Status | Result reason |
| --- | --- | --- |
| Page missing or binned | `skipped` | `page_gone` |
| Publish, and the page has nothing to publish (`pageHasPendingDraft`), and it is not in the caller's one open content change | `skipped` | `already_live` |
| Unpublish, and the page is already offline | `skipped` | `already_offline` |
| Person missing or no longer allowed to act on the site, token no longer allowed to do this publish, or `can` inside the existing publish function throws forbidden | `skipped` | `no_longer_allowed` |
| Token missing or revoked | `skipped` | `token_revoked` |
| Token expired | `skipped` | `token_expired` |
| `publish_page` or `unpublish_page` row with no page id | `failed` | `This schedule has no page.` |
| Token paused, or pause-all | deferred 15 minutes | the schedule stays `scheduled` |
| Blocking checks, and no `override_reason` was stored | `failed` | the check messages |
| No address, or a system page on unpublish | `failed` | the existing message |

Notify the scheduling person on `failed`, reusing `publish_failed` (`server/services/notify.ts:10`). Success already notifies from the publish job (`server/services/publish.ts:251`). A skip is audit only. Do not email.

A failed fire does not retry. Checks will not start passing because the clock moved. The person fixes the page and schedules again, or publishes now.

### Conflicts

**Edited after scheduling.** The draft is not frozen and the page is not locked. Fire publishes whatever the draft is then, through the Publish button's path, including a whole single open change as above. The GUI and `list_page_schedules` set `edited_since: true` when `draft_revision` differs from the stored one. That flag does not block the fire.

**Another publish is running.** A publish of a different page just waits in the publish lane. The worker already runs one publish job at a time (`runJobsOnce` claims one per lane). A publish of **this** page (`workflow_state = approved`) makes the fire defer 30 seconds, without using up attempts. Four attempts must not be able to drop a schedule because a render ran long. `LEASE_MS` is 5 minutes (`server/services/jobs.ts:24`).

**Page deleted.** `binPage` cancels pending rows. If a job is already due, the handler skips with `page_gone`. A binned page is not published. `rebuildPublishedSite` already drops deleted pages (`server/services/publish.ts:552`).

**Site archived.** The v2 drain never opens it (`activeSites`). The handler defers if it is reached anyway. Jobs stay queued. Making the site `active` again lets the next tick claim due jobs. There is no archive-site operation in the product today (`status` is only set in tests); the column exists (`server/db/install-migrations.ts:27`) and the worker already honours it.

**Worker down at the time.** `claimNextJob` takes `run_at <= now`. When the process starts, due schedules fire in order (`run_at`, then id). Late is still published. There is no "too late" window. Docker restart plus the lease already covers a crash mid-job (ADR 0009). A `fire_schedule` job that crashes after enqueueing the publish but before marking `done` must be safe to run again: if the schedule is already `done`, return; if it is still `scheduled` and a publish job for that schedule's page is `queued` or `running` with this schedule's id in the result, do not enqueue a second one. Store the publish job id on the schedule **before** returning from the handler, in the same write as the enqueue.

**DST and zones.** Resolved at schedule time, as above. The stored value does not change when the zone database or the site zone changes.

### How the later listing rebuild reuses this

Do not build it. Leave these pieces, and say so in `docs/16-operations.md`:

- Per-site drain of due jobs (`drainOtherSites`).
- A future `run_at` on a job row.
- `DeferJob`, for "a publish is in flight, try again shortly".
- `settings.timezone`, so "03:00 local" is computable.
- `schedules.kind` as a string, so a later `rebuild_listings` row can exist. That job should re-queue its own next `run_at` after a success, the way `ensureBackupScheduled` (`server/services/backup.ts:523-532`) decides whether a backup is due. It should not grow a cron expression language.

The backup job stays install-wide. `backupHome` (`server/services/backup.ts`) queues it on the lowest-id active site. Do not fold it into `schedules`.

### Policy

Reuse `page.edit` and `page.unpublish`. Both are publisher (`shared/roles.ts:49-51`). Do not add `page.schedule`. There is no separate publish right (ADR 0005), and a schedule is that same act with a clock.

`authorise` (`server/services/policy/authorise.ts:29-36`) is the only check on the four operations. The operation files do not call `can`, `atLeast`, `effectiveRole`, or read `isOperator`.

Extend `PageAffordances` (`shared/capabilities.ts:5-10`) and `pageAffordances` (`server/services/policy/affordances.ts:78-88`):

- `schedulePublish`: `page.edit`, and the page is not `approved`.
- `scheduleUnpublish`: same predicate as `takeOffline` (live, not system, not `approved`, `page.unpublish`).
- `cancelPublishSchedule`: `page.edit`.
- `cancelUnpublishSchedule`: `page.unpublish`.

The Vue page reads those flags. It does not call `can()`.

### GUI

On the page editor, in the header actions next to Publish (`app/components/editor/EditorWorkspace.vue:163`).

- A Schedule control when `schedulePublish` or `scheduleUnpublish` is true.
- The control shows the site zone name ("Schedule, site time UTC").
- A pending row shows the wall time in the site zone, and the viewer's local time on a second line when it differs.
- `edited_since` shows the sentence "Edited since this was scheduled. The later draft is what will go live."
- Cancel on a pending row when the matching cancel affordance is true.
- While the page is `approved`, hide the control. `app/pages/pages/[id].vue:9-14` already hides Take offline and Delete in that state. Do the same for schedule.

The composable `app/composables/usePageSchedule.ts` calls `api()`. The page and the component do not.

Thin handlers, same shape as `server/api/v1/pages/[id]/publish.post.ts`:

- `POST /api/v1/pages/:id/schedule-publish`
- `POST /api/v1/pages/:id/schedule-unpublish`
- `POST /api/v1/pages/:id/schedules/:scheduleId/cancel`
- `GET /api/v1/pages/:id/schedules`

Each reads the session, builds the GUI principal, and calls `invoke()`. No schema beyond what the operation already parses. No service import.

Site zone field: `app/composables/useGeneralSettings.ts` and `app/pages/settings/general.vue`, next to the title pattern. Admins already reach that screen through `settings.manage`. The help text names the zone and says schedules already saved keep their UTC instant.

### MCP

New file `server/services/agent/schedule-operations.ts`, spread into `OPERATIONS` with one line next to `...ADMIN_OPERATIONS` (`server/services/agent/operations.ts:1765`). Do not add the tool bodies to `operations.ts` or `admin-operations.ts`. Both are over the 400-line cap and the baseline only shrinks.

Legacy door, same shape as `rebuild_site`: `run` throws, `allowGui: true`, `runGui` set, `input` is the defined operation's input. `invokeDefined` is what actually runs.

| Tool | Group | Level | Action (deny rules) | REST |
| --- | --- | --- | --- | --- |
| `schedule_page_publish` | content | decide | `edit_sections` | `POST /pages/{page_id}/schedule-publish` |
| `schedule_page_unpublish` | content | decide | `manage_pages` | `POST /pages/{page_id}/schedule-unpublish` |
| `cancel_page_schedule` | content | decide | `edit_sections` | `POST /schedules/{schedule_id}/cancel` |
| `list_page_schedules` | content | read | (page.read via level) | `GET /pages/{page_id}/schedules` |

`schedule_page_unpublish` sets `group: 'content'` explicitly so it sits with `publish_page`. The action stays `manage_pages`, so a token denied `unpublish_page` is denied this too. `toolGroupOf` would otherwise file it under `site_ops` (`server/services/agent/discovery.ts:128-130`).

Add `schedule_page_unpublish: 'page.unpublish'` to `RIGHT_OVERRIDE` in `discovery.ts`. The others fall out of the existing level defaults (`decide` → `page.edit`, `read` → `page.read`).

Undo, matching `delete_media` (defined `undo` plus a legacy snapshot):

- Undo of a schedule that is still `scheduled` cancels it.
- Undo of a schedule that already fired refuses. The publish or unpublish has its own undo. Say that in the tool text.
- Undo of a cancel puts the row back to `scheduled` and enqueues a new wake-up job, if `run_at` is still in the future and the partial unique index is free. Otherwise it refuses.

Tool text, short, under `TOOL_DESCRIPTION_MAX_CHARS` and `TOOL_SUMMARY_MAX_BYTES` (`shared/budgets.ts:185-190`). State:

- `at` is site-local `YYYY-MM-DDTHH:mm`, not UTC. Read the zone from `list_page_schedules` (`timezone` on the reply) or from `get_settings` (`settings.timezone`). A publisher may not have `get_settings` (`settings.manage`). The list reply is the one they can call.
- Nothing goes live until that time. Editing after scheduling changes what goes live.
- If this page is in the caller's one open content change, the fire publishes that whole change, same as `publish_page`.
- `publish_page` and `unpublish_page` remain the "do it now" tools.
- One sentence in `server/services/agent/mcp-docs.ts` where the publish steps are, pointing at the schedule tools when the person named a time. Do not add a new guide that blows `DESIGN_GUIDE` or the server-instructions cap. A line in the existing publish step is enough. Count it against `AGENT_BUDGET_TOKENS.guides` only if the file's measured size is already tested; if a test fails, shorten the line rather than raise the budget.

`update_settings` already takes `settingsPatchObject` through `mcpSnakeSchema` (`server/services/agent/admin-operations.ts:125-132`). Adding `timezone` to the patch schema exposes it. Update that tool's one-line description to mention the site time zone. Do not add a new settings tool.

Reply shape for a schedule: `schedule_id`, `kind`, `page_id`, `at` (wall time in the current site zone), `at_utc`, `timezone`, `folded`, `status`, `edited_since`, `note`.

### Files by layer

Transport (session, principal, `invoke` only):

- `server/api/v1/pages/[id]/schedule-publish.post.ts`
- `server/api/v1/pages/[id]/schedule-unpublish.post.ts`
- `server/api/v1/pages/[id]/schedules.get.ts`
- `server/api/v1/pages/[id]/schedules/[scheduleId]/cancel.post.ts`

Operations:

- `server/services/ops/pages/schedule_page_publish.ts`
- `server/services/ops/pages/schedule_page_unpublish.ts`
- `server/services/ops/pages/cancel_page_schedule.ts`
- `server/services/ops/pages/list_page_schedules.ts`
- `server/services/ops/registry.ts` (four names)
- `server/services/agent/schedule-operations.ts` (legacy doors)
- `server/services/agent/operations.ts` (one spread line only)
- `server/services/agent/discovery.ts` (`RIGHT_OVERRIDE` for the unpublish schedule)

Policy:

- `server/services/policy/affordances.ts`
- `shared/capabilities.ts`

Domain (no `can`, no HTTP):

- `server/services/schedules/schedule.ts` (insert, replace, cancel, list)
- `server/services/schedules/fire.ts` (the job handler)
- `server/services/schedules/undo.ts` (snapshot capture and restore)
- `server/services/jobs.ts` (`DeferJob` only)
- `server/services/worker-handlers.ts` (register the handler)
- `server/services/pages.ts` (`binPage` cancels pending schedules; a short call, no new logic in that file)
- `server/services/settings.ts` (no `renderProjection` change; timezone rides the existing patch)
- `shared/settings.ts`
- `shared/zoned-time.ts`
- `shared/budgets.ts`
- `shared/ids.ts`

Repo (the only new Drizzle):

- `server/repos/schedules.ts`
- `server/repos/install-sites.ts` (`siteStatus`, one query)
- `server/db/schema.ts`
- `server/db/migrations/0020_schedules.sql`

Client:

- `app/composables/usePageSchedule.ts`
- `app/composables/useGeneralSettings.ts`
- `app/components/editor/PageSchedule.vue` (the control; the page does not call `api()`)
- `app/components/editor/EditorWorkspace.vue` (slot or the new component)
- `app/pages/pages/[id].vue` (pass affordances; hide while `approved`)
- `app/pages/settings/general.vue` (the zone field)

New files stay under 400 lines. New functions stay under 80 lines and complexity 20. Do not add lines to `server/services/publish.ts`.

## Acceptance criteria

- A publisher schedules a page for a wall time in the site zone. The page stays a draft and can still be edited. At that UTC instant the worker seals the current draft and queues a normal publish. The live release is the same kind of release as a button press, and rollback still lists it.
- An unpublish schedule takes the page offline at that instant, with the redirect if one was stored.
- The same four actions work from MCP with a token whose owner is a publisher, and fail for a token whose owner cannot edit or cannot unpublish.
- A second schedule of the same kind replaces the first. The replaced job does not publish.
- The conflict table above holds: edit-after, publish-in-flight, deleted page, archived site, worker down, DST gap, DST overlap.
- A site with no `timezone` key behaves as UTC.
- Demo sandboxes can schedule. The golden is not special: a sandbox is a copy, and its worker already drains its jobs (`server/plugins/02.worker.ts:34-43`).

## Tests

Targeted, then the suite. `npx vitest run <files>`.

- `tests/zoned-time.test.ts`: UTC, a normal offset, the spring gap rejected, the fall overlap returns the earlier instant and `folded`.
- `tests/schedule-publish.test.ts`: create, replace, the 200 cap, the lead and the horizon, cancel, bin cancels, fire publishes the draft as edited after scheduling, fire skips `already_live` and `page_gone` and `no_longer_allowed`, a removed membership and a deactivated identity skip `no_longer_allowed`, a path-only change still publishes, an open change still goes live when the scheduled page already matches, checks fail once and do not retry, `approved` defers without incrementing attempts, a due job fires after the clock jumps (worker down), an archived site defers and an active site then fires, unpublish redirect, system page refused, rollback after a fired schedule still restores the previous release.
- `tests/schedule-publish-agent.test.ts`: the four tools through `invoke` as a token, deny rule on `edit_sections` blocks schedule publish, deny rule on `manage_pages` blocks schedule unpublish, a read-only token is refused, undo cancels a pending schedule and refuses a fired one. Publish budget increments on fire, not on schedule. Revoking a token cancels its pending schedules. A revoked token at fire time skips `token_revoked`. An expired token skips `token_expired`. A token made read-only, given a deny rule, or pinned to another site skips `no_longer_allowed`. A paused token, and pause-all, defer 15 minutes without counting an attempt. A session schedule ignores both.
- `tests/use-page-schedule.test.ts`: the composable posts the wall time and renders `edited_since`. Affordances hide the control while `approved`.
- One settings test: patch `timezone`, unknown zone rejected, and no rebuild job is queued.

Use the existing in-memory site fixture. Advance `ctx.now`. Do not sleep.

PR 2 also verifies the editor in the browser on port 3110: schedule, see the pending row, edit the draft, see `edited_since`, cancel, and confirm Take offline and Publish still work. Check a narrow viewport. The schedule control wraps in the header; it must not cover Publish.

## Docs and changelog

Same PR as the behaviour, per `_common.md`.

- `docs/10-essentials.md`: scheduled publish, what it does, page editor and MCP.
- `docs/04-gui.md`: the Schedule control and the site zone on Settings, General.
- `docs/13-data-model.md`: the `schedules` table, and that timestamps stay UTC.
- `docs/14-api.md`: the four routes.
- `docs/16-operations.md`: jobs section, `fire_schedule`, and the note that a nightly listing rebuild should reuse this worker rather than add a queue.
- `docs-site/guide/review-and-publish.md`: a person can schedule a page, in the site time zone, and can cancel it. A late server still publishes. Editing before the time changes what goes live.
- `docs/agent-gateway.md`: one sentence and the tool count, via `npm run agent-docs`.
- Then `npx tsx scripts/docs-site-gen.ts` so `docs-site/reference/tools.md` and `docs-site/reference/api.md` match.
- `server/services/agent/mcp-docs.ts`: the one line in the publish steps.
- Changelog fragment in the PR that ships the editor (PR 2), `changes/unreleased/scheduled-publish.md`:

`- **Scheduled publish.** A publisher can set a time for a page to go live or come offline, in the site time zone, from the page editor or from an agent. The page stays editable until then.`

PR 1 does not add a changelog bullet. The tools are not the feature a person sees until the editor lands. If PR 1 merges alone, agents can already call the tools; the fragment still waits for PR 2 so the changelog matches the release note a person reads.

## Risks

1. **`publishOwnedChangeOr` can publish more than the page.** That is the Publish button's rule (`server/services/agent/changes.ts:209-212`). A schedule on a page inside a four-page change publishes all four. The tool text and the editor have to say it. Open question 1 is the alternative.
2. **`publishPage` still calls `can()`.** The fire path depends on that legacy check for "person lost access". Do not delete it in this work, and do not add a second check in the operation.
3. **`operations.ts` and `admin-operations.ts` are over the line cap.** One spread line is the whole edit to `operations.ts`. A description tweak is the whole edit to `admin-operations.ts`. New tool text goes in the new file.
4. **Double fire.** A crash between enqueue and marking `done` can publish twice. The handler writes the publish job id before it returns, and a second run sees it.
5. **Process-runtime drain ignores `archived`.** The handler defers. Without that, archiving the process site would not stop its due schedules.
6. **Zone default UTC.** A site that never opens Settings will schedule in UTC. The control shows the zone name so it is not silent. Open question 3.
7. **Partial unique index.** Replacing must update the old row's status before inserting. Same transaction, in the repo.
8. **Guides budget.** One extra sentence in `mcp-docs.ts`. If `tests` that measure the guide fail, shorten the sentence. Do not raise `AGENT_BUDGET_TOKENS`.

## Size and pull requests

L. Two PRs. PR 2 is not user-facing without PR 1, and PR 1 is not the feature a person can find without PR 2. Merge PR 1 first. Land PR 2 immediately after. Do not announce the feature on PR 1 alone.

### PR 1 — Schedule engine, settings zone, MCP

**Scope.** Table, migration, repo, zone conversion, settings field, four operations, worker handler, `DeferJob`, MCP doors, agent docs, the general-settings zone field (admins need it before anyone can leave UTC). No page-editor control.

**Files.** Everything in the layer list except `usePageSchedule.ts`, `PageSchedule.vue`, `EditorWorkspace.vue`, and `pages/[id].vue`.

**Migration.** `0020_schedules.sql`. Empty on existing sites. Settings JSON gains nothing until someone sets a zone; reads default to UTC.

**Tests.** All of the server tests above. Not the composable test and not the browser pass.

**Docs.** The `docs/` pages, agent docs, `mcp-docs.ts`, `docs-site` reference regen. Not the changelog fragment. `docs-site/guide/review-and-publish.md` waits for PR 2 so the guide does not describe a button that is not there. PR 1 may add a sentence to `docs/16-operations.md` and `docs/14-api.md`.

**Risk.** Agents can schedule as soon as this merges, before the editor has the control. That is acceptable for one PR of lag. The tool text is the contract.

**Size.** M.

**Depends on.** Nothing.

### PR 2 — Page editor

**Status.** Done in the editor pull request: the schedule control, cancel, `edited_since`, the guide and the changelog.

**Scope.** The schedule control, affordances wired through, cancel, `edited_since`, hide while publishing. Browser check.

**Files.** `usePageSchedule.ts`, `PageSchedule.vue`, `EditorWorkspace.vue`, `pages/[id].vue`, the composable test, `docs-site/guide/review-and-publish.md`, the changelog fragment, and this plan file ticked.

**Migration.** None.

**Tests.** `tests/use-page-schedule.test.ts`, plus the browser pass on port 3110.

**Docs.** The guide page and the changelog fragment.

**Risk.** The header is already crowded (`EditorWorkspace.vue:149-166`). The control has to wrap, and Publish stays the primary button.

**Size.** S.

**Depends on.** PR 1.

## Open questions

Closed in review.

### 1. A page inside an open change

**Decision.** Publish the whole change. Fire calls `publishOwnedChangeOr`, which is what the Publish button and `publish_page` already do.

**Why.** Two meanings of "publish this page" will surprise people. The button already publishes the rest of that one change. The schedule does the same thing, later. The editor and the tool text say so.

### 2. Access and tokens before fire time

**Decision.** A person who is gone, or who no longer has the right, skips with `no_longer_allowed`. Do not email. The existing `can()` inside `publishPage` / `unpublishPage` is the person's check. Do not add another.

A schedule with `token_id` set does not outlive that token. Revoking the token cancels its pending schedules (status `cancelled`, result reason `token_revoked`, audited) before the token row is marked revoked. Those writes are sequential: the token lives in `install.db` and the schedules live in each site file, so one SQLite transaction cannot cover both. At fire time a missing or revoked token skips with `token_revoked`, which covers a site the revoke did not reach. An expired token skips with `token_expired`. A token that is read-only, denied, or pinned to other sites skips with `no_longer_allowed`. A paused token, or the pause-all switch, defers 15 minutes and does not count an attempt, so the pause switch stops scheduled agent actions. A session-created schedule (`token_id` null) ignores tokens and the pause-all switch.

**Why.** A removed publisher should not keep changing the live site. A revoked token should not keep a later publish either. Pause is temporary, so the schedule waits instead of being cancelled.

### 3. Default time zone

**Decision.** Default to UTC. The schedule control shows the zone name. An admin sets it under Settings, General. Do not block scheduling.

**Why.** Refusing until a zone is set stops the feature on every current site. UTC matches `docs/13-data-model.md:9`. Showing the name on the control is what stops a silent mistake. Stored instants stay put if the admin fixes the zone later.
