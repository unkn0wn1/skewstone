# 0051: Stack and dependencies

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0001](0001-nuxt.md), [0009](0009-sqlite-drizzle-and-jobs.md), [0011](0011-named-tracking-integrations.md), [0014](0014-first-party-vue-editor.md), [0016](0016-xai-oauth.md)

## Decision

The builder, the API and the renderer are a Nuxt 4 app: Vue, Vite, TypeScript, Nitro. The editor is first-party Vue, with Tailwind and the Flowbite module. Do not depend on Gissen, Page Composer or Puck.

Storage is SQLite through Drizzle. Migrations run on start. Jobs are rows in the builder's database, claimed with a lease. There is no second queue and no Redis.

Static HTML is not `nuxt generate`. Publish renders with Vue. That rule is [0041](0041-static-output-and-publishing.md).

Tracking is named integrations: GA4, Tag Manager, Plausible, Cookiebot, plus Matomo, Umami and Fathom presets. Up to ten https scripts may be added, each marked necessary, analytics or marketing. A raw head snippet exists only when the owner turns on custom code (`choices.customCode`). That is the 7 December amendment of 0011: no raw slot is the default, not a ban. Google tags wait for consent unless the owner says otherwise. Plausible, Umami and Fathom do not use cookies and do not raise the banner.

Sign in with xAI is off unless `SITEBUILDER_ENABLE_XAI_OAUTH=1`. The route is 404 when the flag is off (`tests/xai-oauth.test.ts`). Bring-your-own-key is unchanged.

## Today and target

**Today.** The app is Nuxt 4, SQLite and a jobs table (`server/services/jobs.ts`). The xAI route is 404 unless the flag is set (`tests/xai-oauth.test.ts`). Tracking matches `shared/settings.ts`, including `tracking.scripts` and `choices.customCode`.

**Target.** The same stack. The checks still to write are the dependency ban (no Gissen, Page Composer or Puck) and "no second queue". Jobs as the system principal through `invoke()` are [0042](0042-one-core-and-ai-parity.md), not a second queue.

## Consequences

- The dependency ban and "no second queue" are checks still to write. They attach here, not to a separate editor ADR.
- The xAI flag test and the consent tests are the gates that already exist.
- "This repo is Nuxt" does not need a test.
