# 0054: Publish queue merges waiting publishes; volume raises an alert

- **Status:** Proposed
- **Date:** 2026-12-20
- **Supersedes in part:** [0018](0018-agent-gateway.md) (the 10 publishes an hour and 30 a day refusal)

## Context

Publishing already runs as one `publish` job at a time per site. A token that published eleven changes in a redesign hit a silent hourly refusal of 10. Two publishes waited an hour with no sign on screen or in the tool reply. Each finished publish also sent its own "is live" notice.

A runaway loop should be noticed. Ordinary publishing, including a redesign split across several changes, should not be refused for volume.

## Decision

**Merge waiting review publishes.** While a publish job runs, later review publishes for that site stay queued. When the next job is claimed, it takes every queued review publish on the site into one rebuild: one release, one Cloudflare purge. Each change is still checked at request time and published exactly once. A failing check still refuses that change before anything is queued. Unpublish jobs and site rebuilds stay separate. A publish that arrives while a job is running waits and joins the next rebuild.

**Say the real state.** A publish reply is `queued`, `publishing` or `live`, with a job id and a way to check (`get_change` when the publish is a change, otherwise `get_job`). `get_job` is a content read: a publisher may read a job they started, or a lead job that absorbed theirs. Policy decides that. The builder shows "Publishing now" or "Queued: goes live after the publish in progress", with an estimate from the last live publish when that duration is known, then "Live". Ordinary use does not get 429.

**Alert, do not throttle.** `publishPerHour` (default 30 on a new token) is an alert threshold. Crossing it raises one alert per token per hour to site admins, in Agents > Alerts and the normal notification channel, naming the connection and the count, with Revoke. Edits per minute stay as they are. Stored `publishPerDay` stays on the token row and no longer refuses.

**Hard ceiling.** A token is refused only at 300 publishes an hour. That is high enough that a person or a redesign never hits it, and low enough to stop a tight loop from filling the job table. The reply says it is the server ceiling and how long to wait.

**One live notice per batch.** When a merged publish goes live, each person it was published for gets one message listing what went live.

**Publish several changes.** `publish_changes` (`change_ids[]`) is on REST, MCP and the builder (Agents > Changes, Publish selected). The batch uses the merged queue.

## Consequences

- A redesign of many changes can go live without waiting an hour in silence.
- New tokens get `publishPerHour` 30. A stored 10 that was the old default is migrated to 30, so those tokens do not alert at 10. A later deliberate threshold stays. Demo tokens keep 10.
- The demo door still caps a token at 10 publishes an hour; that number is now the alert threshold, not a refusal.
- ADR 0018's hourly and daily publish refusals no longer apply.
