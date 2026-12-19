# Operations

**Draft, v1 baseline.** How the builder is installed, kept running, backed up and upgraded. Hosting and publishing are in [08-hosting.md](08-hosting.md).

## Install

- **Supported path: Docker Compose** on one small VPS ([ADR 0007](decisions/0007-single-site-install.md)):
  - `builder`: the Nuxt app (GUI, API) and the job worker,
  - `nginx`: serves `current/` and media, to Cloudflare or to the optional `caddy` service,
  - `caddy` (optional, `--profile https`): automatic HTTPS with Let's Encrypt when Cloudflare is not in front,
  - volumes: `data/` (`install.db` and `sites/<id>/`), `media/` (originals and renditions), `releases/` (release folders and the `current` symlink). Compose starts a one-shot `prepare` service first: it creates `data/sites` and `data/edge` and gives those two directories to uid 1000, so nginx cannot leave them owned by root.
  - an environment file with `SITEBUILDER_SECRET_KEY`, the builder origin and, optionally, the Cloudflare Access audience tag. Google Workspace mail is connected in Settings, not with SMTP host settings.
- Quickest path, no Node or Cloudflare needed: `sudo ./deploy/quickstart.sh --site example.org --builder builder.example.org --email you@example.org`. It prepares `/srv/skewstone`, writes `.env`, starts builder, nginx and Caddy, and seeds the first admin. A later run reads the site, builder and email from that file, so those flags can be omitted. `--tls internal` tells Caddy to sign certificates itself when the names are not public. Walkthrough: `docs-site/guide/vps.md`.
- An install script (`deploy/install.sh --dir /srv/sitebuilder`, needs Node on the host) creates the data, media and site folders, writes an environment file and a secret key, then prints the `docker compose` command to build and start the containers. If you use Cloudflare, fill in the Access audience and zone id in `.env` before starting; Access goes only on the builder hostname. Without Access, people sign in with their password and can turn on two-factor sign-in.
- Back up `SITEBUILDER_SECRET_KEY` separately, at install. It is not included in site backups.
- Node with systemd and no Docker is not supported. `deploy/systemd.md` describes that layout; there is no unit file and CI does not run it.


## Background jobs

From [ADR 0009](decisions/0009-sqlite-drizzle-and-jobs.md):

- A `jobs` table and one worker loop inside the builder process. It polls every second, claims the oldest due job by setting a lease (`lease_until`), runs it, and records `done` or the error.
- **Retries** with backoff (30 seconds, 2 minutes, 10 minutes), up to the job's maximum attempts. A job whose lease runs out (for example after a crash) is claimed again.
- **Concurrency:** `publish`, `render_preview` and `run_checks` share one lane with concurrency 1. `media_renditions` has its own lane with concurrency 1. Light jobs (`send_email`, `purge_cache`, `fire_schedule`) run in a third lane.
- **Scheduled publish:** `fire_schedule` runs at `run_at` and queues a normal publish or unpublish of the current draft. A page that is already being published, or a token that has used its publish budget, waits 30 seconds and does not use up an attempt. A site that is not active, a paused token, or the pause-all switch waits 15 minutes the same way. A revoked token skips with `token_revoked`. An expired token skips with `token_expired`. A person who can no longer act on the site, or a token that can no longer publish that page, skips with `no_longer_allowed`. A nightly listing rebuild (expired pins, past events) should reuse this worker and `settings.timezone`, not add a queue. The daily backup stays install-wide, queued on the lowest-id active site.
- **Publish:** the worker renders only the changed pages into a new release folder (hard-link copy of the previous one), switches the `current` symlink, and enqueues a `purge_cache` job. Purge is by Cloudflare cache tag and is skipped until `SITEBUILDER_CLOUDFLARE_ZONE_ID` and a Cloudflare API token (`cloudflare_token` secret or `SITEBUILDER_CLOUDFLARE_TOKEN`) are set. Release folders live under `SITEBUILDER_SITE_ROOT` (default: next to the database).
- **Headless Chromium** (for checks and AI screenshots) runs inside the builder container, one instance at a time. The server should have at least 2 GB of RAM; 4 GB is comfortable.
- The GUI follows a job through `GET /api/v1/jobs/:id` (publish progress, upload processing).

## Email

Outbound email is needed for invites, password resets and operational notices, so it is part of v1. The transport is decided in [ADR 0015](decisions/0015-gmail-workspace-mail.md).

- **v1: Google Workspace**, through the Gmail API. In Settings > Integrations, add a Google OAuth client (id and secret) and connect a Workspace account such as `noreply@`. An operator can also set an install mailer in **Global, Mail**. A site with its own mailer sends as itself. A site with none uses the install mailer. If neither is set, nothing is sent. No app passwords, and no SMTP settings in v1. SMTP or Postmark can be added later behind the same mail-transport interface.
- The OAuth client needs the Gmail API enabled and this redirect URI: `{builder origin}/api/v1/settings/mail/google/callback`. The install mailer uses `{builder origin}/api/v1/install/mail/google/callback`. The scopes are send-only, plus reading the account's email so Settings can show who is connected. Refresh and access tokens are stored encrypted at rest and are never shown again. Install tokens live in `install.db`, not in a site file.
- When a site has no mailer and the install mailer sends, the from address is the site's from address if Google accepts it, otherwise the install default. If Google refuses the site address, mail is sent from the install default with reply-to set to the site address, and the site's mail settings say so.
- The from address defaults to the connected account and can be set in Settings (it must be a send-as address Google will accept).
- Settings has a **test-send**, so the operator can confirm mail works before inviting anyone.
- Emails (except the test-send) are sent through `send_email` jobs, so a slow Gmail call never blocks a request, and failures retry. If the connection expires, reconnect it in Settings.
- In development, messages are written to a file outbox unless a Workspace account is connected. `SITEBUILDER_MAIL_OUTBOX` always forces the outbox, including in tests.
- v1 emails:

| Email | To | Priority |
| --- | --- | --- |
| Invite | New user | must |
| Password reset | User | must |
| Published | Publisher (the person, or the token owner) | must |
| Publish failed | Admins | must |
| Emergency rollback done | Admins | must |
| Backup failed, disk nearly full | Operators | must |

- Users can turn off the non-security emails in their notification settings. In-app notifications always happen.
- Plain, short, in the organisation's name, with one button linking into the builder. No tracking pixels.

## Backups and restore

- **What:** the whole install, nightly: `install.db` (people, roles, the operator flag, AI tokens) and every site's database and media originals, into one folder per run with a manifest and SHA-256 checksums. Renditions and releases are rebuilt on restore. See [ADR 0028](decisions/0028-local-backups.md).
- **Where:** a folder on the server (Global › Backups; default `/opt/skewstone/backups`). Copy it off the box yourself. Kept: everything from the last 48 hours, then 14 daily and 8 weekly.
- **Encryption:** optional, with a dedicated backup key shown once. The secret key is not in any backup; keep it separately ([15-security.md](15-security.md#secrets)).
- **Status:** every run is `ok`, `failed` or `skipped` with the reason; operators see a banner when a run fails. Backups are operator-only, including on a one-site install.
- **Restore:** [how-to/backup-and-restore.md](how-to/backup-and-restore.md). Do a test restore twice a year.
- **Export** (Global > Backups, for "own your site"): still to come. The backup archive is already enough to restore this install; a portable JSON export will follow.

## Monitoring

- `GET /api/v1/health` for uptime checks (any external monitor).
- Global > System (operators): builder version, disk space of the data directory, last backup, and one row per site (database size, job queue, last publish). Root domain and Cloudflare zone are shown read-only from the environment. The version is `package.json`, plus the build commit when the image was stamped with one. `GET /api/v1/system` and `GET /api/v1/install/system` return the same payload. `databasePath` is the data directory, not one site's file.
- Alerts by email to operators: backup failed, disk over 85 per cent, a job failed after all retries, Cloudflare token rejected.
- Structured JSON logs to stdout (Docker collects them). Errors carry a reference id that is also shown to the user.

## Multisite

One install can hold several sites: a SQLite file per site plus one small shared `install.db` for people, memberships, sessions, AI tokens, sites and domains ([ADR 0021](decisions/0021-multisite.md), delivered in stages by [ADR 0025](decisions/0025-multisite-delivery-plan.md)). The site pool starts once a site exists. `SITEBUILDER_MULTISITE` is ignored. Stages 1 to 6, stage 7 import (`scripts/site.ts import`, #72) and the manual-mode Domains screen (#74) are built. Cloudflare for SaaS is not yet. An install with one site keeps the plain paths.

**Where the first site lives.** `SITEBUILDER_DB_PATH` (Compose: `/var/lib/sitebuilder/data/sitebuilder.db`), `SITEBUILDER_MEDIA_DIR` and `SITEBUILDER_SITE_ROOT` are the pre-move paths. On start, when `install.db` has exactly one site still marked `legacy` and `sites/<id>/site.db` is not there yet, the builder copies that site into `<data>/sites/<id>/` (`site.db`, media originals and renditions, the live release and the previous one). It checks integrity, row counts and checksums first. Then it sets `storage_ref` to `v2` and writes `install_settings.layout_moved`. The backup of that copy is `<data>/pre-v2-move-<stamp>/` with a `MANIFEST.txt`. The old files stay until a later start has checked the new file again. That second check removes the old database and empties its media directory and the old releases, and leaves `install.db`, `sites/` and the moved marker. The directories themselves stay, because Compose mounts them. If the removal fails, the start logs a warning and carries on. An old database whose bytes no longer match the copy is left in place. A new install never writes `sitebuilder.db`: seed creates the first site under `sites/<id>/`. `sitebuilder.db.moved`, beside the old database, is one line: the absolute path of the new `site.db`. The process opens `sites/<id>/site.db`. It does not open the marker, and it does not open the old path once the row is `v2`. A second start copies nothing. If the copy or the check fails, the process exits, `storage_ref` stays `legacy`, and the old files are unchanged. A `sites/<id>.partial` directory left by a crash is removed and the copy runs again. If `sites/<id>/site.db` is already there and matches the old file (integrity, page count, page ids and titles, media ids), the start only flips the row. If the two differ, the start stops and overwrites neither. Publish jobs stay queued until `edge/public-site.conf` is in place. That file names `sites/<id>/current` and `sites/<id>/media`. The nginx entrypoint copies it to `/etc/nginx/public-site.conf` and reloads only after `nginx -t`. Until the builder has written it, nginx uses `deploy/public-site.default.conf`, which still points at the pre-move paths. A backup taken before the move restores onto the old paths and leaves an existing `sites/<id>/` tree where it is. The next start moves again when the two match, and stops when they differ. Demo mode does not run this move.

**Flags** (all in the builder's environment, see `deploy/env.example`; each step needs the ones above it):

| Variable | Effect |
| --- | --- |
| `SITEBUILDER_INSTALL_DB=/var/lib/sitebuilder/data/install.db` | Where `install.db` lives. Every install has one; the default is next to `SITEBUILDER_DB_PATH`, which names the data directory and the pre-move file, not the live database. A fresh install does not copy a site file into it on start. A classic file that `install.db` has not met is copied once, when that file is opened or when a migration still has to read it. A row that is already `v2` stays `v2`. An identity that already exists is not overwritten. `install.db` is the authority for passwords, sessions, two-factor, invites and resets (`install_settings.sessions_authority`). The site file does not keep those. A site file that still has them is backed up (`.pre-0019-<stamp>.bak` beside the site file and beside `install.db`) and then the columns and the `sessions` and `auth_tokens` tables are dropped. Roles are copied only for people it does not know yet, and only while the site file still has a role column. AI tokens still in the site file move into it, each limited to that site ([ADR 0031](decisions/0031-person-scoped-tokens.md)); one it already holds is never overwritten. A failure is logged (`install.db sync failed` or `session copy into install.db stopped`) and the builder carries on. |
| `SITEBUILDER_ROLES_FROM_INSTALL` | No longer needed. A person's role on a site always comes from `install.db`: an active identity with an active membership, or the platform operator flag (every site, no membership needed). Changes to people in the builder are written to `install.db` straight away. |
| `SITEBUILDER_MULTISITE` | Ignored. The pool starts once a site exists. Sites are at `/s/<slug>`, `/api/v1/s/<slug>/…` and `/agent/s/<slug>/…`. With one site, `/pages`, `/api/v1` and `/agent/mcp` are that site. With several sites, a signed-in browser's short address is the last site that session opened. One sign-in works on every site the person belongs to, with their role there. |
| `SITEBUILDER_SITES_ROOT_DOMAIN=skewstone.com` | Optional. Gives each new site a built-in address `<slug>.<root>` (needs the wildcard DNS and edge config below). |
| `SITEBUILDER_SITE_POOL_CAP=32` | How many site databases the builder keeps open. |
| `SITEBUILDER_EDGE_SYNC=0` | Optional. The builder keeps `edge/sites.conf` in step whenever `<data>/edge` exists (see below). Set this to `0` to stop that. |
| `SITEBUILDER_SITES_DATA_ROOT` | Optional. Directory that holds each v2 site's files (`sites/<id>/`, with that site's database, media and releases). Default: the directory that contains `install.db`. |
| `SITEBUILDER_SOURCE_SECRET_KEY` | Used only when importing a standalone install with `npx tsx scripts/site.ts import`. The source install's secret key, needed only if that source stores secrets. Alternatively pass `--source-key-file`. Never printed. No default. |

**What you get**

- **Sites.** A platform operator creates a site from **Global, Sites**, or with `POST /api/v1/sites` (`{ "name", "slug"?, "kit"?, "content"? }`). `kit` is `riverside`, `lumenvale`, `haven`, `ledger`, `atelier` or `gather`. `content` defaults to true; false applies the look only. The same command is `npx tsx scripts/site.ts create --kit <key> --slug <slug> --admin-email <email>` (`--no-content` for the look only). Each new site gets `<data>/sites/<id>/` with its own `site.db`, media, releases and `current`, and the creator is its first admin. Someone who is not a member of a site gets a 404 there. With one site, the plain paths are that site. With several sites, a signed-in browser's plain paths are the last site that session opened, and every site is also at `/s/<slug>/…`.
- **Switcher.** The left rail shows a site switcher once a person can open two sites ([04-gui.md](04-gui.md#several-sites)). Choosing a site opens `/s/<slug>/…` and remembers it.
- **Invites.** A site admin uses **Settings, Users**. An operator uses **Global, People**. The token is stored hashed in `install.db`. Mail goes out when the site has a mailer, or when the install mailer is set; otherwise the admin is shown a one-time link (`/invite#token=…`), valid for 7 days. Someone who already has an account is given a membership and can sign in and open the site at once. For a site admin the reply does not say whether the account already existed. An operator can grant the operator flag from Global, People.
- **People.** `list_people` reads identities and memberships. An operator sees every person. A site admin sees people on sites they administer, and only those memberships. A token cuts the list to its `site_ids`. Disable on one site records who and when. Putting that membership back needs `override_site_disable: true`. `deactivate_account` ends every session and pauses every token. `reactivate_account` does not resume those tokens. The last operator cannot be cleared or deactivated.
- **Tokens.** An operator lists tokens across sites with `list_all_tokens`, including app connections. Pause and revoke stay `update_token` and `revoke_token`. A site admin still sees tokens listed on the door site. A token limited to named sites cannot deactivate a person, set the operator flag, or change a membership on a site outside that list.
- **Worker and backups.** The worker drains every active site, and one site failing does not stop the others. One install-wide backup covers every site (ADR 0028). The daily job is queued on the site with the lowest id, and a backup job on any other site does nothing.
- **Re-rendering a live site.** After a server release changes how pages render, an admin rebuilds that site from **Settings, Publishing**, or calls `rebuild_site`. It queues a publish job, and the worker re-renders that site's live pages with its own paths, plugins and release writer. Drafts stay as they are. `rollback_site` returns to the previous release. With the builder stopped, `npx tsx scripts/republish.ts <slug-or-id>` does that re-render directly, and `--all` does every active site. It opens `install.db` and the site at `sites/<id>/`, the same paths the running server uses. `SITEBUILDER_DB_PATH` only finds the data directory.
- **Plugins** are installed per site, so two sites can run different versions of a plugin ([plugins.md](plugins.md)).
- **AI tokens** belong to a person and work on every site that person can open, with their role there. The address to give a connector is `/agent/s/<slug>/mcp`. With one site, `/agent/mcp` is that site. With several sites, a token limited to exactly one site can use `/agent/mcp`; a token for several sites gets `410` there and the message names the per-site address. A token can be limited to some sites, and one from before [ADR 0031](decisions/0031-person-scoped-tokens.md) stays on the site it was made on. Elsewhere it gets `403` ([agent-gateway.md](agent-gateway.md#tokens-belong-to-people)).
- **Import.** `npx tsx scripts/site.ts import --from <copy dir> --slug <slug>` brings a site in as a v2 site (#72). The copy is `install.db` and `sites/<id>/`. When it holds more than one site, pass `--site <slug-or-id>`. A pre-move copy with `sitebuilder.db` still imports. Always run it on a copy of the source data, never a live directory. If the source stores secrets, pass its key with `--source-key-file` or `SITEBUILDER_SOURCE_SECRET_KEY` (never printed). Re-running for the same source or slug is refused.
- **Domains and the edge config.** `server/services/multisite/domains.ts` keeps each site's hostnames in `install.db` (built-in `<slug>.<root>`, custom domains `pending` until an operator confirms the DNS, one primary, the rest redirect). `npm run edge-config -- --install <install.db> --out <dir> --sites-root <dir>` writes `sites.conf`: one nginx server block per v2 site with live domains, a 301 for redirect domains, and an empty 404 `default_server` for unknown hosts. Once `<data>/edge` exists, the builder keeps that file in step with `install.db` (a couple of seconds after start, every 10 seconds, and straight after a site is created; it only rewrites the file when the text changes). Set `SITEBUILDER_EDGE_SYNC=0` to stop that. The nginx entrypoint reloads when the file or a site's live maps change, and only after `nginx -t` passes. The public site is `edge/public-site.conf` (copied to `/etc/nginx/public-site.conf` by the entrypoint). After the first site moves, that file points at `sites/<id>/current` and `sites/<id>/media`. Other sites stay in `sites.conf`. Include that file by name. A wildcard `sites-edge/*.conf` would also load `public-site.conf` and the public server would be declared twice. **Settings, Domains** is the manual-mode screen for this: a site admin adds a custom hostname and sees the DNS records to create (a CNAME, or an ALIAS / flattened CNAME for a bare domain, pointing at the built-in address, and a TXT record at `_skewstone.<hostname>`). A platform operator confirms those records and puts the address live, or marks it failed. A live custom address can be made the primary; a custom address that is not the live primary can be removed. Every site uses the same Domains screen. Every change syncs the edge config. Cloudflare for SaaS is not built yet.
- **nginx variable room.** Edge sites add per-site map variables, and the default 64-byte hash bucket is too small ("could not build variables_hash" from `nginx -t`). The shipped `deploy/nginx.conf.template` sets `variables_hash_bucket_size 128;` and `variables_hash_max_size 4096;`. Keep both lines if you use your own nginx config.

**Switching it on** no longer needs a flag. Upgrade and restart. The nginx, DNS and smoke steps are in [how-to/multisite-go-live.md](how-to/multisite-go-live.md).

**Rolling back.** Rolling back this release is restoring the backup taken just before the site file lost its passwords and sessions, not redeploying the previous image. That backup is the pair of `.pre-0019-<stamp>.bak` files beside the site database and beside `install.db`. The previous image selects `sessions` and the password columns, so it cannot open a site file that no longer has them. Unsetting `SITEBUILDER_MULTISITE` does nothing. `install.db` is the authority for people and sessions, so keep it with the site database. AI tokens live only there; if the file is replaced they stop working and must be made again.

**Run the copy by hand.** `npm run install-db -- --site <sitebuilder.db> --install <install.db>` prints what changed. `--site` is the classic pre-move file, not `sites/<id>/site.db`. A second run with nothing changed prints all zeros.

**Not built yet** (planned in ADR 0025): Cloudflare for SaaS on the Domains screen, the cutover that moves skewstone.com in as a second site (the stage 7 import script is ready), and retiring the demo's process-wide sandboxes. Rolling a site back does not restore which plugin versions were enabled.

## Liquid Glass kill switch

Glass is off unless an admin turns it on for a site. To stop it quickly: set `SITEBUILDER_GLASS=off` and restart (the next render of every site drops the hooks; `rebuild_site` rewrites the live pages), or turn the site toggle off in Settings > Publishing, or roll the site back (releases pin the glass settings). For an instant stop without a rebuild, nginx can answer `/glass.js` with an empty script: pages then keep their normal buttons and cards.

## AI agent tokens

- An admin or operator token can create users (`invite_user` with `active: true`) and mint, rotate and revoke tokens from chat; the new secret is returned once. Minted tokens expire after 90 days unless the caller says otherwise. See [ADR 0018](decisions/0018-agent-gateway.md#amendment-7-december-2026-tokens-mint-tokens).
- **Provider choice:** minted secrets persist in chat history and the AI provider's logs. Run agents that hold admin or operator tokens on a provider or plan that does not train on your chats and has minimal or zero data retention.
- **Clean-up:** the audit log (`agent.token.created`, `agent.token.regenerated`, `agent.token.revoked`, `user.created`) names the token that acted. Revoke with `revoke_token`, Settings, Agents, or `npm run agent-token -- revoke agt_...`; `npm run agent-token -- pause-all` stops every token.

## Upgrades

- Releases follow semantic versioning. On the release branch, `npm run changelog:release -- X.Y.Z` folds each file in `changes/unreleased/` into CHANGELOG.md under `## vX.Y.Z (date)`, in lexicographic filename order, and deletes those files. Pass `--date YYYY-MM-DD` to set the date; otherwise it is today's UTC date. With no fragments the command leaves CHANGELOG.md unchanged. Then bump `version` in `package.json`. The rest of the cut (tag, GitHub Release, demo) is in [releasing.md](releasing.md). Release notes say what changed in the block API ([ADR 0006](decisions/0006-site-layer.md)).
- Upgrade: take a backup, check out the new tag and rebuild the image (`docker compose build`; no image is published yet), then start it. On start the builder runs database migrations, migrates section documents forward where a section type changed, and recompiles the render bundle with the site layer. The job worker then queues one re-render for each site whose live release was rendered by a different app version. The version is `package.json`, plus the build commit when `SITEBUILDER_BUILD_COMMIT` is set (a 7 to 40 character hex sha; `docker compose build` passes that variable through) or when the process can read `git rev-parse HEAD`. `deploy/quickstart.sh` exports that commit from the checkout before it builds. The image has no `.git` directory, so without the export the stamp is the package version only and a rebuild of the same version does not re-render. Drafts stay drafts. The new release is the same kind of full rebuild as **Settings, Publishing** (`rebuild_site`), so `rollback_site` can return to the previous one. A second start queues nothing. A rebuild that fails is retried on the next start, and it is not queued again while that job is still waiting. Each site is its own job, so start-up does not wait for the renders. The public demo does not do this: the golden snapshot and visitor sandboxes stay as copied. With `SITEBUILDER_WORKER=0` nothing is queued, because the worker is what queues it.
- When it has finished, **Settings, Publishing** shows a new release, kind Full rebuild, state Live. Recent activity has `site.rebuilt` with reason `upgrade`. An admin can still rebuild by hand, or roll back.
- `sites.last_published_at` in `install.db` is the time a release last became the live one. That includes a publish, a rebuild, a page or part taken offline, and a rollback. A rollback counts as a publish. Global, Sites reads that column. Restarting does not clear it, and opening a site does not write over it.
- An operator can archive a site from Global, Sites, or with `set_site_status`. The files stay. The edge drops the host, and the switcher leaves the site out. Restore puts it back. The last active site cannot be archived.
- Migration `0018_showcase_shape.sql` is one of those site-database migrations. It writes the showcase shape (round corners, pill controls, a lifted shadow, airy sections, display type, heavy headings, plain photos) onto the current draft and the published brand when the theme is `showcase` and no shape field is set. A brand that already has any shape field is left as stored. Page sections are not changed. A site file runs it when the builder opens that site, which is before the site is read or published. A second run changes nothing.
- Read the CHANGELOG entry for the release first: it lists what breaks for self-hosters.
- If a migration fails, the builder does not start and the previous image can be run again against the backup.

## When the AI provider is down

The builder must be fully usable without the AI.

- If the provider times out, errors, or the key is rejected, the current AI turn stops cleanly: changes already made stay in the draft (each tool call is its own valid operation), and the panel says what happened.
- The panel then shows "The assistant isn't available right now. Everything else works as normal." with a retry button. Editing, preview, review and publish are unaffected.
- After 3 failures in 5 minutes the builder stops trying for 2 minutes (a simple circuit breaker) to avoid long waits.
- When a monthly cost cap is reached, the panel says so and the rest of the builder carries on.
