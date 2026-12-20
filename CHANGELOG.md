# Changelog

Releases follow semantic versioning ([docs/16-operations.md](docs/16-operations.md)). The npm packages under
`packages/` are versioned and published separately.

## Unreleased

Changes since the last release are one file each in [`changes/unreleased/`](changes/unreleased/). Cutting a release
folds them into the next version heading.

## v0.4.0 (2026-12-20)

- **Draft photographs.** A full-page picture waits until photos below the fold have loaded and decoded, and keeps the opening viewport so a full-height hero stays the size a visitor sees.
- **Docs: Cloudflare in front of an install.** The hosting guide now walks through the Cache Rule that lets Cloudflare cache published HTML, the zone id and Cache Purge token used after publish, and the WAF skip rule that lets MCP, OAuth and `/.well-known/oauth-*` through. Bot Fight Mode cannot be skipped by a rule.
- **Docker image uses Node 24.** The builder image now runs the same Node version as CI.
- **Footer legal links sit in their own nav.** The columns footer draws privacy and terms links in a Legal landmark beside the copyright line, with space between the links so they wrap cleanly on a phone. The classic footer keeps its Legal nav and uses the same spacing.
- **Fresh Docker installs can write the first site.** Compose runs a one-shot `prepare` service that creates `data/sites` and `data/edge` and gives those directories to uid 1000 before nginx mounts them. A provision that fails before the site is usable no longer holds the slug. Seed puts a text Hero on the draft Home page so it can be published.
- **MCP on by default.** The agent gateway is on unless `SITEBUILDER_AGENT_GATEWAY` is `0` (or `false`, `off`, `no`). Operators upgrading who never set the flag will now have MCP and the agent REST API on; every call still needs a token or an OAuth connection. To turn it off, set `SITEBUILDER_AGENT_GATEWAY=0` and recreate the builder (`docker compose ... up -d`). On the public demo, public hostnames still get 404.
- **Installs pull a published image.** A release tag publishes `ghcr.io/unkn0wn1/skewstone:<version>` for linux/amd64 and linux/arm64. Compose and the quickstart pull that image; building from source stays available with `deploy/docker-compose.build.yml`. A running builder used about 70 MB at idle and about 220 MB with Chromium open. Building from source needs about 3 GB, or swap.
- **Global area for operators.** Sites, System and Backups now live at `/global`. A site admin no longer sees those screens, including Backups on a one-site install. `get_system_status` reports `databasePath` as the data directory, and per-site figures are in `sites`.
- **Install mailer.** An operator can set up mail for the whole install in Global, Mail. A site with no mailer of its own sends through that one, and the site's Integrations screen says which mailer is in use.
- **People and tokens in Global.** Operators manage everyone and every token from `/global/people` and `/global/tokens`. A site admin keeps a cut-down Users screen. A site admin invite no longer says whether the account already existed. A token limited to named sites cannot deactivate a person or change the operator flag.
- **Quieter covers and overlay cards.** A cover photograph stays visible above the words, the ink behind those words stays at least `COVER_SCRIM_MIN_INK_PCT` for any heading length, overlay cards no longer hide the picture under a flat slab, and a new Lumenvale site opens its inner pages the way Ledger does.
- **Quieter kit defaults.** A new site's title is plain type, the menu button has no filled circle, and a cover hero darkens only the band behind the words.
- **Republish one site, or every site, from the command line.** `scripts/republish.ts` takes a site slug or id, or `--all`, and re-renders that site's live pages from `sites/<id>/`. Drafts stay as they are. Run it with the builder stopped.
- **Sign-in lives in the install.** Passwords, sessions, two-factor, invites and password resets are read from the install database on every site, including the first. A restart no longer drops a session that was only there, and a password changed there stays changed.
- **Short addresses follow the site you last opened.** An install with one site keeps `/pages`, `/api/v1` and `/agent/mcp`. With several sites, a signed-in browser returns to the last site it opened, and a connector token for one site can still use `/agent/mcp`. A token for several sites is told to use `/agent/s/<slug>/mcp`. The `SITEBUILDER_MULTISITE` setting is ignored.
- **The first site moves into `sites/<id>/` on start.** Its database, media and live release are copied, checked, and then served from there. The old files stay, `sitebuilder.db.moved` names the new database, and the public nginx config follows the new tree. A failed copy leaves the old files serving.
- **Sign-in lives only in the install database.** A site file no longer stores passwords, two-factor, last sign-in, sessions or invite links. Rolling this version back means restoring the backup taken just before that change.
- **A new install starts as a normal site.** Seed and quickstart create the first site under `sites/<id>/` and do not write `sitebuilder.db`. An older data directory still moves on the next start, and the old files are removed only after a second start has checked the new copy.
- **Kit snapshots, showcase copies and site import use `sites/<id>/site.db`.** `scripts/publish-kit.ts`, the showcase scripts and `scripts/site.ts import` open the per-site database next to `install.db`. A pre-move copy with `sitebuilder.db` still imports.
- **Public nginx loads every site.** The shipped template includes the generated edge files, so a second site's hostname is served on a Docker install. The bundled Caddyfile still lists only the first site, the builder and the preview host; a later hostname needs a Caddyfile edit, Cloudflare, or a wildcard certificate.
- **Connect an AI app with OAuth.** ChatGPT, claude.ai and Grok can send a person through this builder to allow a connection. The connection lasts 30 days, follows the sites that person can open, and can be read only or read and edit.
- **Guide: connect an AI app.** The connect guide now walks through OAuth: copy the MCP address from Settings › Agents, sign in, and allow the app. Cursor was tried against a real install. ChatGPT, claude.ai and Grok follow each vendor's current help and are marked as not yet tested with Skewstone.
- **App connections cannot mint tokens.** An AI app connected with OAuth cannot make or rotate a bearer token, so Disconnect takes the app's access away. Ordinary bearer tokens can still mint. An app connection may pause or narrow another token, and cannot widen, extend or resume one.
- **Pausing a token keeps its access.** Pausing or resuming a token with `update_token` used to reset it to full access and drop its deny rules. Now a change writes only the fields you send. Check any read-only token, or token with deny rules, that was paused before this release.
- **See connected AI apps.** Settings › Agents shows the address to paste into an app, a switch for this site, and each connected app. Your account can disconnect your own.
- **Company sign-in providers.** An operator can save OpenID Connect providers in Global, Sign-in. The login button is not in this change.
- **Company sign-in.** An operator can require company sign-in for an email domain, allow a provider to create a site-less account, and let an invited person accept by signing in with the provider. Operators keep a password.
- **Company sign-in.** The login page can sign a person in with an enabled OpenID Connect provider. The first visit links a matching account; later visits use the provider subject. The callback is bound to the browser that started sign-in.
- **Page list.** A section can list pages from a folder, a page type, or a chosen set. The cards follow the published pages, and the title is the link.
- **Page date, tags and hide from lists.** A page can carry a date, up to eight tags, and a choice to stay out of folder lists. The page tab also sets the social image.
- **Page lists stay current.** Publishing or unpublishing a page redraws every page that has a Page list, each folder with published pages gets a feed, and a nightly rebuild drops pins and events that have passed. A page publish also clears the cached feeds. A draft change of page type does not move the page in a type list until that page is published.
- **A page per person in Global.** `/global/people` lists each person once, with a site count. Add a person opens the invite form. Open a person for memberships, the operator flag, two-factor, deactivate, tokens and recent activity. The Sites table shows membership status, not the role. `get_person` reads one person with the same site cut as `list_people`.
- **Plugin backend contracts.** A plugin can declare the backend a block calls, and the site sets an https address or a path on its own domain. The address is confirmed like any other external address, and the page allows that host only where the block is used.
- **Official plugin signing key rotated.** The official catalogue and new official packages are signed with `522a79c4eb8a02a4`. The previous official keys are no longer trusted, so a package signed only with a retired key cannot install as Official. Plugins already installed keep the trust recorded at install. The catalogue index carries a single signature, so a 0.3.x install rejects a catalogue signed with the new key until that install upgrades.
- **Official plugins and core 0.4.0.** gift-tiers and match-thermometer are 1.1.3. poster is 1.0.1. team-grid and testimonials are 1.0.5. Each `sitebuilder` range is `>=0.1.0 <0.5.0`, so a 0.3.x install and a 0.4.0 install both accept them. Templates, CSS and block versions are unchanged. Range hints in the plugin checker now take the upper bound from the core version (the next minor while the core is 0.x). `changelog:release` refuses a version that an official plugin rejects. Signing and publishing stays with the maintainer.
- **Publish replies name a check a publisher can call.** `publish_page`, `publish_site_part`, `publish_brand` and `publish_page_type` still say queued, publishing or live, and `check` is `get_job`. A publisher may call `get_job` for a job they started, or for a lead job that absorbed theirs. Tokens that stored the old hourly default of 10 now alert at 30, matching a new token.
- **Publish queue.** Waiting publishes on a site go live as one rebuild. The screen and the AI reply say Publishing now, Queued, or Live. A token is not refused for ordinary publish volume; crossing its hourly threshold raises one alert with Revoke. `publish_changes` puts several open changes live together.
- **Published links keep the live title.** Publishing a page that links to another page uses that page's published title. A draft rename no longer gets written into the live site.
- **Scheduled publish.** A publisher can set a time for a page to go live or come offline, in the site time zone, from the page editor or from an agent. The page stays editable until then.
- **Showcase bare cards keep space inside the hover tile.** A rows card has no padding of its own, so the lift used to raise a tile whose edge sat on the words. The showcase theme now pads those cards and pulls them back by the same amount, so the text still lines up with the heading. On hover the tile takes the card surface and the card radius. Reduced motion skips the lift.
- **Site-part preview.** Opening the menu or footer editor on a page with a full-height photo hero no longer stretches that photo down the canvas. The preview pins viewport units to the device screen, so the frame can stay as tall as the page.
- **Site search.** Visitors can search a published site in the browser. The index is written at publish, pages marked noindex or hidden from site search stay out of it, and turning search on does not create a page.
- **Small fixes.** An invite to a required company-sign-in domain now tells the person to use the **Sign in with …** button, and the invite link still opens that page. Settings no longer shows two items labelled Publishing: the rules screen is **Who can publish**, and the releases screen is **Releases**. Leftover “editor” role wording now says Designer. Backup tools in the MCP reference and in `list_ops` / `describe_op` say they are operator-only. The bundled Caddyfile no longer asks for a certificate for `PREVIEW_HOST`; preview links stay on the builder host.

## v0.3.1 (2026-12-18)

- **Docs: Cloudflare Access is optional.** The ADRs, the agent gateway guide and the hosting docs now say the builder's own sign-in is the security boundary and Access is an optional extra layer. ADR 0042 records that `/agent` stays the permanent token door and `/api/v1` is cookie-only, so plan PR 8 needs no Cloudflare change.
- **Undo covers the site, not access (ADR 0029).** A change to pages, blocks, sections, media, brand, nav, page types or a publish can still be undone. Users, roles, the operator flag, invites and agent tokens are audited instead, because undoing one would hand the access back. The tools still undo some of those access changes; taking that out is a later change.
- **One policy path, one account, token life, mail per site (ADR 0035–0037).** Accepted: core decides access in one place, a person has one account across sites, a token lasts 90 days unless "never" is chosen when it is minted, and each site sends its own mail, or the install mailer when it has none (from the site's address when that transport allows it). The running app is unchanged in this pull request.
- **Audit log record.** ADR 0038 (accepted 15 Dec 2026) makes the audit log the safety net for access changes that cannot be undone. It decides what a row holds, that the log is append-only, which rows live in the site file and which in `install.db`, who may read them, a 400-day retention, and that the log itself is not undoable. The running app is unchanged.
- **Architecture review and ADR 0039 (proposed).** A review measures every write path from the GUI, REST and MCP to storage and finds that `invoke()` checks no rights, so each client's handler decides; it ranks the findings and plans the pull requests that fix them. ADR 0039 records the shape Spencer chose: `invoke()` is the only way into the core, one REST API generated from the registry serves the GUI, the CLI and any app with the same bodies, there is no separate agents API, and MCP tools come from the same registry. The running app is unchanged.
- **Delivery pipeline.** ADR 0040 (proposed) records CI as the gate, Husky as the required local run of the same checks, a staging install that pulls a green main, and upgrades of the content installs with a backup and a rollback. The running app is unchanged.
- **Architecture review.** Twelve Proposed records, one per theme, plus a verdict for every older ADR. ADR 0042 states ADR 0039 in full, and the rules Spencer set on 15 Dec 2026: no confirmation step, plugin origins on the one install and on the audit row, a 30-day window for the bin, site deletion and plugin data, and `write_secret` as a one-way overwrite. `ARCHITECTURE.md` is the map, split into what is built and what is decided. Nothing old is rewritten or deleted here; status lines and the docs cut are the follow-up.
- **Easier edits for an AI.** An agent can change one nested field without resending the whole prop, can look up each field's name, type and meaning, and is asked to show the draft and say what changed before it publishes. The long "site content is data" warning is sent once, with a short marker on each reply.
- **The rate-limit wait is the time left in the window.** `retryAfterSeconds` is how long until the oldest counted call drops out, and the message names that number.
- **A token's site list is visible.** `get_site` `you.site_scope` and each `list_sites` entry say whether this token can use the site. Creating a site does not add it to a limited token; the result says the owner can add it in Settings, Agents, or mint a token for it.
- **A change that covers more than one page or site part is titled by that scope.** One page or one site part still takes the title of the latest edit.
- **Settings, Agents shows which sites a token works on.** The form says so before you mint it. You can narrow the list. "All your sites" is offered when the token's followOwner affordance says so: your own token, and an operator's token when you can act as them. Any other token keeps a named list on this screen.
- **Agent tokens last 90 days unless you choose otherwise.** A new token expires 90 days from when it is made. “Does not expire” is a choice you tick, or `null` when you mint one, not what a blank field used to mean. Tokens that had no expiry now expire 90 days after this update. An expired token is refused in the same way as a revoked one, and the token list shows when each one runs out.
- **A kit’s look can land on a site that already has pages.** `apply_kit_look` drafts the brand, header and footer, and sets layout defaults for new sections. It does not import photos and it does not edit existing pages.
- **Page saves use one body.** `apply_page_ops` takes `base_revision`, the operations, and a reason. The page editor sends "Autosaved in the page editor". Undoing that save reverses the batch. The call stays GUI-only.
- **Publishers can change words, not the look.** A publisher can add, rename and reorder menu items, and edit banner text and footer words. Header layout, colours, the logo, section CSS and the rest of the brand stay with a designer. The role that was called Editor is now Designer.
- **Budget numbers live in one file.** Sheet caps, page weight, the Lighthouse score and the agent limits are constants in `shared/budgets.ts`. The docs name those constants. A stylesheet we ship is capped at its measured size plus 10 percent, rounded up, so a small edit does not move the cap.
- **The builder image includes Chromium.** Draft screenshots use it. The browser files live in `/ms-playwright`.
- **Section CSS wins in the editor canvas.** The canvas scopes its extra sheets with `:where(.sb-canvas)` and inserts them before the page stylesheet, so a section's own background is no longer covered by the warm or card fill.
- **Capabilities.** Sign-in includes the actions a person holds on this site. The site-part editor uses that list, and a site part no longer carries affordances.
- **A change photograph shows the whole draft.** `preview_screenshot` with `change_id` draws that change's draft header, footer, menus and its other pages, the way the site would look after `publish_change`. A preview with no change still uses the published header, footer and menus.
- **The change screen names its site.** `draft_preview_url` is the signed-in builder page, with `/s/<slug>` except on site #1. The notes no longer tell an agent to hand it over as the preview link. A link with no sign-in is `create_preview_link`.
- **A change takes the title of the latest edit.** Continuing an open change no longer leaves the title it was born with.
- **Code layers.** ADR 0052. ESLint holds the layer boundaries, Husky and CI run the same checks, and the suppressions file may only shrink. `edit_site_part` is the one operation on the new path: a handler that calls `invoke()`, `authorise()`, a repo, and a page that reads affordances. Reason is required, and the editor fills it from the action. Nitro no longer auto-imports `server/utils`.
- **Columns props are validated.** Ratio, gap, stack and the sections inside a column are checked. The block is not available yet.
- **Page edit tools accept a column.** A section can be added, moved or edited inside a Columns section, and those edits undo. A page with more than one Columns section names which one. The block is not available yet.
- **Published pages can render a Columns section.** The block is not available yet.
- **The agent reads and diffs Columns sections with each child once.** The block is not available yet.
- Columns sections are available.
- **Columns section accepted.** ADR 0047. Spencer accepted it on 15 Dec 2026. Columns live in one block's props, the page list stays flat, and schemaVersion stays 1. The rest of that record stays Proposed. It is not in the editor yet.
- **Cover hero copy.** A cover hero draws the eyebrow and the second button on a photo, a video and a carousel. A check warns when a cover stores a tone, or when a split or text hero stores a mode, video, poster or slides.
- **Dark mode checkboxes are readable.** Unchecked boxes have a dark fill and a grey border, checked boxes are blue with a white tick, keyboard focus shows a blue outline, and disabled boxes are faded with a dashed border. Light mode is unchanged.
- **Media bin.** The media library and a token send one body for `delete_media`, including `reason`. The library fills the reason: "Moved the photo to the bin in the media library".
- **Demo images with a sandbox cookie.** The demo nginx `/media/` locations name their capture (`$media_file`). A positional `$1` was cleared when the `sb_demo` map matched, so a visitor who had opened the demo got a 404 for every rendition.
- **Design guide.** Subtle motion and a licensed WOFF2 are allowed, the guide states the live CSS caps, and `get_site_kit` says `part` must be "look" or "pages". Plugin CSS the agent sends is capped at 32,768 bytes, the same as the sanitiser.
- **Nested pages can be discarded.** Discarding or undoing a change that created a page and pages inside it removes or takes offline the inner pages first, after menus that pointed at them are put back. A page that still contains a page from outside the change is still refused.
- **Site part tool schema.** MCP and the REST document describe `edit_site_part` with the operation's schema. `reason` is required, the same body the builder sends.
- **Site part save.** The builder and a token send one body for `edit_site_part`: `base_revision`, `ops` and `reason`. Reason is required. The editor fills it from the action, for example "Saved header in the site-part editor".
- **Private trial certificates.** `deploy/quickstart.sh --tls internal` makes Caddy sign certificates for a name that cannot get a public one, such as a `.test` name. A later run reads the site, builder and email from the existing `.env`, and the image is stamped with the git commit so an upgrade re-renders. Settings › System shows that version. A Docker install used to show "unknown", because nothing set `npm_package_version`.
- **The site name once in a home title.** When a page's title (or its search title) is the site name, the published `<title>` is the site name alone, not `Studio Halden | Studio Halden`. Every other page still follows the site's title pattern.
- **Section images use the library alt text.** A section, plugin image or menu tile that names a photo by id and sets no alt of its own uses that photo's alt text and decorative flag. A use that sets its own alt keeps it. A photo with neither still blocks publishing. The focal point stays on the photo.
- **Kit pictures.** The builder and a token send one body for `import_kit_media`, including `reason`. Start from a kit fills the reason: "Imported pictures from a site kit".
- **Import media.** A token `import_media` call queues a photo with no alt text. Alt can be sent on the import or added later with `set_alt_text`. A page that uses a photo with no alt text, and that is not decorative, still cannot publish. Undo cancels an import that has not finished, bins a photo that import added, and restores the previous alt text and focal point when the import reused a photo already in the library.
- **Install anywhere.** The hosting guide describes a Linux host you control. Demo mode reads its site hostnames from the environment, and refuses to start when they are missing.
- **Dead invite links say so at once.** The invite page now checks the link when it opens (new `POST /auth/invite/check`, which does not use the link up), so a used or expired link shows its error instead of a setup form. Someone already signed in as another person is told so, with a Sign out button.
- **Fix: a site made from the Riverside or Lumenvale kit no longer says it is the public demo.** Creating a site from either kit published the demo's banner ("This is a public Skewstone demo") with an "Edit this site" link to the Skewstone demo builder, on any install. The banner is now published only when the public demo builds its sites.
- **Every kit can create a site.** Haven, Atelier and Gather starter figures were `TBC`, which blocks a publish. They are now `—` or `£—`, the same sample figures Ledger already uses, so the sample-content warning still names them and the publish gate does not. Creating a site does not override that gate. A page that still fails a blocking check stays a draft, the rest of the site is published, and the reply lists the checks. A create that fails says why and leaves nothing behind.
- **Kit photos in production.** Creating a site from a kit, and importing a kit picture, reads `scripts/demo-media` from the app root (`SITEBUILDER_APP_ROOT`, `/app` in the image). Official plugin sources, SQL migrations beside the server, and the version in `package.json` use that same root. A built server started from a checkout uses that checkout only when `/app` does not hold the photos. A working directory of `/` does not.
- **A layout names itself on the section.** Cards, gallery, questions, quotes, team and pricing now carry `layout-` on the outer element. The drawing inside was already different.
- **Page op history is a registered read.** `list_page_ops` lists draft ops since a revision. It stays GUI-only. A person without access to pages is refused, and a token still cannot call it.
- **Phone menu at the end of the header.** On a narrow screen, and on a hamburger header at every width, the menu button sits at the end of the row when the header has no button. A header that has a button keeps that button and the menu together at the end. The shell measures 29,943 of 29,962, and the page cap is 400,124.
- **Multisite invites, sign-in times and no-mail invites.** A person who accepts an invite to a second site is now active on that site's Users screen and can be given an AI token. The Users screen shows the real last sign-in on a multisite install. Inviting on an install that cannot send email now returns the one-time link and says no email was sent, instead of promising one.
- **Media folder.** The library and a token upload into the site's own media folder. On the demo, that folder is the visitor's sandbox. A background import uses the same folder.
- **A site role on an operator is refused, not ignored.** An operator has full access on every site whatever role is stored on them, so setting one now fails with a message to clear the operator flag first (REST, the builder and MCP alike). The Users screen shows an Operator badge, disables the role control with a note while the flag is on, and gives operators an Operator checkbox to turn the flag on or off. The last operator cannot clear their own flag.
- **Access settings are no longer undoable.** Changes to users, roles, the operator flag, invites and agent tokens are recorded in the audit log instead of the undo list. Site content keeps its undo. A change recorded earlier is refused with a clear message if someone tries to undo it.
- **The last operator cannot be deactivated, and an operator invite carries no site role.** Deactivating the only active operator is refused, as clearing their flag already was. An invite that makes an operator with a site role is refused: invite them with the role none. The Users screen no longer picks Publisher when an operator with no site role has the flag cleared; core decides and its message is shown. The changes list hides Undo on older access rows, which cannot be undone.
- **An operator's token follows that person.** Issuing one no longer pins it to the site you happen to be standing on. A named site list still narrows it. A token for anyone else still defaults to this site. Rotating an operator's token no longer pins it either, and another operator can clear the list of an operator's token that was pinned before this change, so it follows that person again.
- **CSS room is the PageSpeed mobile budget.** Site CSS, one section, the block allowance, plugin CSS and per-type CSS are larger. The page cap is their sum, 400,027 bytes. Shell, glass, theme, chrome, focal and shape caps are unchanged.
- **Plugin head links.** A head link that takes its address from a plugin setting is written only when that address is a site path, this site's own origin, or an origin the plugin declared. Any other address is left off the page, and saving the setting says so. A declared origin is kept only when it is already `https://` and a lowercase host.
- **Plugin sections.** The design guide tells an agent to use a core layout first, and a plugin section only when none of those layouts draw the structure.
- **A plugin fills a section.** A manifest may set `slot` to `section`. Leaving it out means the same. `header`, and every other slot, is refused.
- **Plugin templates.** A plain link (`{{textlink}}`), a presence section on an image, link, rich text or number, and several class bindings in one attribute. An enum on a block may set a default. Packages that use the new forms need sitebuilder 0.3.1.
- **Poster.** An official section for one large line, one image beside it, and up to three short facts. Layout is split or stack. Split is the default.
- **Draft previews show the unpublished look.** A page preview uses the draft brand and any draft header, footer, banner or menu when those are not live yet, and the photograph says so. Plugin scripts stay off in previews and share links, with a note that the widget runs once the page is published, and the photograph waits for images to load.
- **Preview-link docs match the builder host.** A new link uses the builder origin. The how-to no longer tells you to set a second hostname.
- **A preview link can use the builder address.** A 43-character `/s/<secret>` on the builder host is served without cookies or an authorization header. A site address under `/s/<slug>/` stays a normal builder page. A new link uses `SITEBUILDER_PREVIEW_ORIGIN` when that is set, and the builder origin otherwise.
- **Preview links work on every site.** On a multisite install, the preview host finds which site a `/s/<secret>` link belongs to through an index in `install.db` (secret hash to site), and serves that site's page and photos. Links made before the index are copied in on first use. Before, a link made on any site but site #1 showed the ended page.
- **Draft previews show photos on every site.** On a multisite install, builder previews point photos at the site's own `/api/v1/s/<slug>/preview/media/` route, and that route reads the site's media folder. Before, every preview asked site #1's folder, so photos on other sites were broken.
- **A draft photograph comes back as a picture.** `preview_screenshot` returns the WebP, and the MCP reply includes it as an image, so the agent can see the page.
- **A draft photograph shows the page's photos and fonts.** `preview_screenshot` loads this site's images and uploaded WOFF2 files, and the builder's preview scripts. A brand task photographs the home page with the unpublished brand. A missing browser is reported as `invalid_state`.
- **Draft screenshots are photographs of the page.** `preview_screenshot` returns a WebP of the HTML the publisher already draws, not a labelled wireframe.
- **Docs: the repository describes Skewstone, not the project's own servers.** The deploy bundles for the public demo and skewstone.com, and their nginx test, moved to the maintainers' private ops repository. The release, plugin-publishing and demo guides now give steps that work on any host. The hosting guide no longer lists the project's hostnames, and the ADRs no longer name containers. The no-Varnish check now covers every file under `deploy/` (`tests/nginx-config.test.ts`).
- **Publish status.** After you publish the brand, a page, a page type or a site part, the screen keeps reading until the status leaves Publishing (every few hundred milliseconds, for up to 30 seconds). If it is still publishing then, it asks you to refresh instead of staying on Publishing until you reload.
- **Rebuild the live site.** `rebuild_site` queues a re-render of every live page into a new release, and leaves drafts, approvals and content as they are. An admin runs it from **Settings, Publishing**, or as an agent, when a server release changed how pages render or the live site looks out of date. `rollback_site` returns to the previous release.
- **Registry read kind.** A defined operation's `effect` is `write` or `read`. A read has no reversibility and no undo. A read-only token may call a read, and the call is counted as a read. No operation moved in this change.
- **Git hooks run in a new worktree.** Commit and push checks run there with no extra setup step. A push that only deletes branches skips the pre-push suite. Share preview is for publishers and up.
- **Live sites re-render after an upgrade.** The first start after an upgrade rebuilds each published site in the background. Drafts stay drafts, and Settings, Publishing shows the new release when it has finished.
- **Sections menu.** Sections sits under Design and setup, with Brand and Design, Page types and Settings. It is no longer under Content. The address stays `/sections`, and editors and up still open it.
- **SEO settings.** The SEO and redirects screen loads and saves through a composable.
- **Media alt text.** The media library and a token send one body for `set_alt_text`, including `reason`. The library fills the reason from the action, for example "Saved alt text in the media library".
- **Media focal point.** The media library and a token send one body for `set_media_focal_point`: a focal point in percent, or null, and a reason. The library fills the reason, for example "Set the focal point in the media library".
- **Share preview opens over the page.** Share preview, and Take offline and Delete in the same bar, open as a dialog over the page. They were clipped to the bar.
- **One sign-in for every site.** On a multisite install anyone with an active account can sign in, even with no role on the first site. People with a site land on a site they can open, preferring the site of the domain they used. A person who has not been added to any site yet is signed in too, and sees a clear "no sites yet" message instead of an error. An invite link takes the person through setup, then to sign-in, then to the site they were invited to.
- **Site voice.** How published words should sound is a site setting (Settings, Site voice), at most 1,500 characters. Every agent reads it as `get_site.site_voice` and `sitebuilder://site-voice`. `soul.md` stays with the built-in assistant and the page planner. Outside agents no longer receive it, and a custom personality is not copied into the new field.
- **Split hero lines up with the page.** From 700px the words of a split hero start at the page column, the same edge as the header and a bleed Text and image, instead of one gutter from the screen edge. The photo still fills its half to the edge. `HERO_LAYOUT_CSS` is 2,884 bytes, and the block sheets together are 28,559 of the 131,072 allowance. Pages without a split hero are unchanged.
- **Alt suggestions are reads.** `suggest_media_alt` and `suggest_media_alt_batch` are read operations. A read-only token may ask for a suggestion. The call can cost money and stores no site content. The library sends a reason, the same as the other media operations.
- **Undoing an undo puts the change back.** `undo_page_op` takes `op_id` and a reason. The page editor sends "Undone in the page editor". Undoing that undo re-applies the change, with the same conflict check. The call stays GUI-only.
- **Changing a person's role or status needs an admin, on every door.** `update_user` checks `users.manage` in the user service, so the builder, REST and MCP all refuse a publisher or an editor. A role cannot be set above the caller's own level, and only an operator can change the operator flag.
- **Upload alt text.** A token `upload_media` call accepts a photo with no alt text. Alt can be sent on the upload or added later with `set_alt_text`. A page that uses a photo with no alt text, and that is not decorative, still cannot publish.
- **Media upload.** The media library and a token send one body for `upload_media`, including `reason`. The library fills the reason: "Uploaded <filename> in the media library". After a photo finishes processing it appears in the library; undo bins it.
- **Upload size.** The library and a token use the same upload limits, and the limit depends on the kind. A photo is 25 MB. A video uses the site video limit (default 50 MB). A document or font uses the site document limit (default 25 MB). The old 20 MB cap on a token call is gone.

## v0.3.0 (2026-12-14)

- **Add-panel groups.** Quote, Logo cloud, Testimonials and Team share the heading People and proof. The heading is `group` on the block definition, and the Add panel does not special-case it. Headers, Text, Media, Lists, Calls to action and Embeds still come first; every other heading, including a plugin heading, follows A to Z. Numbers and Timeline stay under Lists. Pricing is not a core section. `list_components` includes `group` only when the heading is not the category, on the summary and the full detail, so an agent sees the same shelf as the editor. Published HTML is unchanged.
- **Atelier.** A site kit for a studio or a portfolio, in `shared/kits/atelier.ts`, registered as `atelier`. Fraunces headings and Inter body, square corners, airy spacing, plain photos. The header is a light hamburger with no button. The footer is simple and light. Five pages: home, work, one sample project, studio and contact. The project page is a standard page, because a story page cannot hold a Numbers section. Figures on that page are TBC. The quality publish records an override for those figures; a later edit still has to fix or override them. Photos are eight Unsplash files under `scripts/demo-media/atelier/`, each at most 120 KB, credited on the media entry. The logo and client marks are SVG in the kit. `get_site_kit` lists those pictures as a manifest, and `import_kit_media` reads the files and turns the SVG marks into PNG. The reply does not include the bytes. New sections start as a text hero, overlay cards in two columns, a columns gallery, a split call to action, and a testimonial strip. The Cards sample includes the same sample photo the builder preview already draws, so an overlay default passes the schema when it is laid over that sample. A new Cards section shows that photo. Published pages that already name their own cards are unchanged. It is not one of the public demo sites. `create_site` accepts `atelier` with the other keys.
- **Block tiers.** A new block sets `tier: 'core'`. `starter` is only for a block whose sample belongs on the all-blocks golden. `STARTER_BLOCKS` and `CORE_BLOCKS` are that field. `core` stays in the library, the Add panel and the agent catalogue, and off that page so the fixture stays byte-identical. Team and Testimonials are `core`, the same as Timeline, Pricing, Divider, Spacer, Button group, Stripe donation and Custom HTML. They were already left off the all-blocks golden. The Add panel is unchanged. The section checklist in the template library plan, the block model, and the contributing notes say the same.
- **Brand shape.** Brand and Design, and `edit_brand`, can set corners, button shape, shadow, section spacing, type scale, heading style and photo framing. The choice is part of the brand document, so `publish_brand` puts it live and undo puts the previous brand back. Leave shape unset and the published CSS is unchanged. A heading rule (only when headings are not heavy) and a framed-photo rule (only when photos are framed) are the new bytes: 237 in the worst case, their own allowance. When a shape is set, the showcase theme leaves out its own `:root` block and the brand's values win.
- **Budget table.** The testing doc lists each cap in one table (the constant, the value, what it measures, and the test), read from the code. The template plan records the order `renderPageHtml` appends style sheets, and why a later sheet wins only at the same specificity.
- **Button group section (#109).** A page can hold one to four buttons side by side (label, link, primary or secondary). Links use the same rules as other buttons. The row uses the existing button styles and stacks on a narrow screen. An agent adds it with `add_component`, the same draft the editor saves.
- **Call to action layouts.** A Call to action takes `layout`: `band` (the centred gradient, and the default), `split` (the heading beside the button) or `panel` (an inset card). A page that omits `layout`, or sets `band`, renders the same HTML as before. Split and panel share the class `cta-open`. The fill, the ink and the button colours are custom properties that the tone sets and the panel overrides, so the sheet is 1,566 bytes and `cta-split` has no rules of its own. It is emitted only for `split` or `panel`. The panel also uses `.sk-center`. The block allowance is 24,317 and the page cap is 127,159; the 19-byte spare stays. The button stays at least 48px and the heading stays an `h2`. The glass hook stays `.btn`. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each layout.
- **Card layouts.** A Cards section takes `layout`: `cards` (boxed, and the default), `plain` (no boxes), `overlay` (words on the photo; every card needs a photo) or `rows` (a list, for news and events). `columns` is `2`, `3` or `4`; left out, or `3`, is today's grid. Each card can take a `label` of up to 40 characters (a date or a category, in words). A page that omits them renders the same HTML as before. Shared primitives are 1,203 bytes and the card-layout sheet is 1,086, so the block allowance is 18,879 and the page cap is 121,721; the 19-byte spare stays. Overlay text is white on an ink scrim. The glass hook stays `.card`. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each of these layouts.
- **Changelog fragments.** An unreleased note is a file `changes/unreleased/<slug>.md` with one bullet. A pull request does not edit the list in CHANGELOG.md, so two open pull requests no longer conflict on that file. `npm run changelog:release -- X.Y.Z` writes the bullets under `## vX.Y.Z (date)` in filename order and deletes the files. With none left, that command does not change CHANGELOG.md.
- **Contact details on starter page types.** Home, Standard and Campaign allow a Contact details section. A page type saved with the original full library gains it when its rules are read, so an existing site can place the section without republishing the type. A person adds it in the editor and an agent adds it with `add_component`; both are checked by the same page validation. Story does not allow it.
- **Create a site from a kit.** `create_site` takes `kit` (`riverside` or `lumenvale`) and `content` (default true). `content` false applies the look only: brand, site parts and per-type defaults, and leaves out menus that would point at a page. It stays operator-only. Deleting the site is the undo. An unknown kit is refused and the message lists the keys. Settings, Sites uses that operation. The command is `npx tsx scripts/site.ts create --kit <key>` (`--no-content` for the look only). `riverside` and `lumenvale` are the kit keys.
- **CSS budget:** every built-in style sheet has a named allowance, and the page cap is their sum. The video hero and the hero size sit in the block allowance, and the split and text hero sheet brings that allowance to 16,590 (spare still 19). The showcase theme layer is 10,076 bytes once the sanitiser has emitted it. Chrome (the consent banner, both logo-pill rules, and the largest hosted-font rewrite) is 2,362. Shape is 237. Focal-point rules have a 1,024-byte reserve, which holds the 26 longest distinct rules. The page cap is 119,432 bytes. Existing pages are unchanged.
- **Call to action band specificity.** The band selectors were above the (0, 1, 1) cap, so the split and panel sheet restated the accent ink and the accent button. Those selectors now sit at the cap. The accent button rule also matches `:where(.cta-open.tone-accent) a.btn` and sets `--btn-hover` to the surface. `.btn:hover` stays at (0, 2, 0) and reads that property, so the accent button keeps the surface colour and every other button still darkens. Split and panel keep their flat fill, because the band's gradient, including the showcase radial, must not paint them. The layout sheet is 1,285 bytes, down from 1,566. The shell measures 29,846 of 29,865. The showcase layer is 4,098 bytes, 4,043 once sanitised. The block allowance is 27,116 and the page cap is 124,039. The 19-byte spare stays.
- **Dark section background.** Any section that takes `background` can set `dark`. The section swaps ink and paper, and muted, line, surface and band with them, using the brand's own colours. Leave it unset and the page is unchanged. The sheet is 252 bytes (the draft was 323), emitted only when a section uses dark, so the block allowance is 19,131 and the page cap is 121,973; the 19-byte spare stays. Links use the text colour. Buttons keep the accent and its text. The brand checker also warns when muted text on that dark background is too faint. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone.
- **Design guidance.** `get_site` returns `design` (the draft theme, shape, fonts, site CSS size, and which section types have CSS) and a `good_practice.design` reminder. Both describe what Brand and Design and the Sections screen already show. The `list_components` summary asks for varied layouts. `build-a-site` has a look step, and `restyle-site` is a new recipe. `sitebuilder://guide/design` explains shape, the six hosted fonts, the layouts that exist, the class hooks and the CSS limits. These are suggestions. A later section adds one line to that guide.
- **Design guide cap.** `sitebuilder://guide/design` is capped at 8,000 characters. It was 10,396. The layouts section is a table generated from each section's schema (`layout`, `style`, and the shared `background`), not a sentence per layout. When to use a value stays on the section, in `list_components` (`fields_guidance`, `use_when`, `props_schema`). Adding a layout adds its name. It does not raise the cap. The guide is 6,500 characters.
- **Divider and Spacer (#108):** two core sections. A divider is a horizontal rule (`<hr>`). A spacer is empty vertical space and is hidden from assistive technology. Both take `space` of `small`, `medium` or `large` (one `--space`, twice `--space`, or `--section-y`), never a length in pixels. The editor, the assistant and an agent token add them through the same section ops. Existing page types that already allowed the previous library gain them on read. The sheet is one shared step plus the hairline, emitted only on a page that uses one, so the section goldens stay byte-identical. The block allowance grows by that sheet (243 bytes), and the spare under it stays 164.
- **E2e pages are per test.** A spec that opens the editor creates a page with a unique title and opens it by id. It no longer clicks the seeded Winter appeal page, so another spec's longer title cannot take the click. A page card or heading is found by its exact accessible name. `tests/e2e-seed-locators.test.ts` rejects a locator for a seeded page title (`Home` or `Winter appeal`) unless the match is exact.
- **Gallery layouts.** A Gallery takes `layout`: `grid` (square photos, and the default), `mosaic` (square photos, and the first spans two by two) or `columns` (each photo keeps its own shape). A page that omits `layout`, or sets `grid`, renders the same HTML as before. Columns passes no crop slot, so the image keeps its width and height, and `sizes` is the column width. Mosaic reuses the shared square crop. The sheet is 323 bytes (the plan draft was 324), emitted only for `mosaic` or `columns`, so the block allowance is 24,640 and the page cap is 127,482; the 19-byte spare stays. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each layout.
- **Gather kit.** A starter for a hall, a club or an event (`shared/kits/gather.ts`, key `gather`). Five pages: home, what's on, one sample event at `/whats-on/sample-event`, hire and membership. New sections start as a split accent hero, a numbers band, a mosaic gallery and an agenda timeline. The header is simple and dark, with a Tickets button. The footer is columns, and dark. Six credited Unsplash photos live under `scripts/demo-media/gather/`. Ticket and room prices are `£—`, with one line saying they are examples. The map and the enquiry form use the same sample sentinels as Haven, so the published page is text, with no third-party script and no iframe. Sponsor marks and the wordmark are SVG in the kit. `import_kit_media` turns them into PNG. The reply does not include the bytes. It is not one of the public demo sites. `create_site` accepts `gather`.
- **Haven kit.** A starter site for a local charity, in `shared/kits/haven.ts`, registered as `haven`. Riverside is unchanged. The look is Source Serif 4 and Atkinson Hyperlegible, warm paper, a terracotta accent and a gold highlight, a centred light header, and a dark column footer. New Numbers sections start plain, new Testimonials start as one large quote, and a new Call to action uses the accent tone. The pages are Home, About, Get help, Give, Volunteer, Stories and one sample story. The story page includes a short text section because that page type requires one. The donation form, the map and the volunteer form use the sample id `your-form` and a placeholder map address. Those exact values still pass the embed check, and the published page draws the static donation preview or a line of text, with no third-party script and no iframe. A real form id is unchanged. Photos are eight Unsplash files under `scripts/demo-media/haven/`, each at most 120 KB, credited on the media entry. The logo and partner marks are SVG in the kit. `get_site_kit` lists those pictures as a manifest, and `import_kit_media` reads the files. The reply does not include the bytes. The quality check publishes this kit on its own and runs Lighthouse and axe on all seven pages. It is not one of the public demo sites. `create_site` accepts `haven` with the other keys.
- **Hero layouts.** A Hero takes `layout`: `cover` (the full-bleed photo, and the default), `split` (the heading beside the photo) or `text` (no photo; the photo is optional only then). An optional eyebrow and a second button sit with the heading. On split and text, `tone` colours the band. A cover page renders the same HTML as before, and the new sheet is emitted only when a page uses split or text. That sheet is 2,750 bytes, so the block allowance is 16,590; the 19-byte spare stays. The header stays solid above a split or text hero. A person sets the layout in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone.
- **Hosted fonts:** Fraunces, Manrope and Space Grotesk join Source Serif 4, Inter and Atkinson Hyperlegible. Each is the Latin subset in regular and bold only (400 is body text; 700 is bold and the nearest face for headings). The files are self-hosted WOFF2 under the SIL Open Font License. `@font-face` is written only for the families a brand names. A site may load three; more than two warns; a fourth is refused. Brand and Design and `edit_brand` choose them. Atkinson Hyperlegible stays the recommended body face. The longest allowed trio is 32 bytes more `@font-face` than the previous three, so the chrome font reserve is 1,333. A page that names no hosted font is unchanged.
- **Kit HTML fixtures.** The fixtures under `tests/fixtures/kits/` pin the markup a kit publishes. Inline style bodies are replaced with the ids of the sheets on the page, and the stylesheet hash is replaced with a fixed token, before the files are compared. A change to a declaration no longer rewrites them. A change to the markup still does. The CSS budget tests still check the bytes, and the kit test still checks that the real style block is under the page cap. Which sheets a page includes is the ids in the fixture.
- **Kit read operations.** `list_site_kits` and `get_site_kit` are read operations for anyone who can read pages, in the builder and for an agent token. The list is a short summary of each kit. `get_site_kit` returns payloads for `edit_brand`, the header and footer, per-type defaults and `create_pages`, and a picture manifest (key, filename, alt, focal, credit, bytes). It does not return the file. A `get_site_kit` reply stays under 20 KB. `import_kit_media` stores those pictures through the same path as `upload_media`, sets alt and focal from the kit, and returns the same id if that picture was already imported. When a page uses plugin sections, `get_site_kit` also names the official plugins and the extra section types to allow on that page type before `create_pages`. Embeds still go through `create_embed`. There is no single write that applies a kit, so each step keeps its own undo. Brand and Design has Start from a kit, which loads the look into the brand draft and can undo that draft. New page has From a kit page. The `restyle-site` recipe follows the same steps and does not change page content.
- **Layout picker.** In the section inspector, a field named layout or style is a radio group. Each choice shows its name, and a small drawing when that value has one. The drawing is chosen from the value, so every section that shares a value shares the drawing. A value with no drawing shows the name only, and the inspector still works. Choosing one writes the same draft property as before, and undo puts the previous value back. Published pages are unchanged.
- **Ledger kit.** A starter for a local practice, in `shared/kits/ledger.ts`. Manrope for headings and body, cool white and navy with one teal accent, hairline borders, compact spacing and a calm type scale. The header is simple and light, with the placeholder phone number and a Book a call button. The footer is light columns. New sections start as a split hero, plain cards in three columns, a split call to action, questions in columns, and a team list. Six sample pages: home, services, one service, prices, about and contact. Prices are `£—` and labelled as examples. Quotes say "Sample quote". Names are "Name Surname". Four office photographs are new WebP files under the Unsplash licence; three portraits are reused from the Riverside files. The map and the booking form use the sample map address and the sample Calendly address. The page draws a static note, with no frame and no third-party request. It is not a public demo site, and Lumenvale is unchanged. `create_site` accepts `ledger` with the other keys.
- **Logo cloud (#111):** a section for partner or supporter logos. Each logo is a media-library image with required alt text and an optional link. Greyscale is optional. The grid and the greyscale filter are existing theme rules (the cards grid and `.trust-logo`). The only new CSS is a 51-byte link rule, so the block-sheet allowance grows by those 51 bytes and the spare stays 19. The published page is static HTML: responsive images from the existing renditions, with width and height set, and no client script.
- **Lumenvale takes Ledger's look.** The public demo keeps Lumenvale's pages, words and pictures, and its header and footer. Brand, theme and the layouts a new section starts with come from the Ledger kit, not from a second copy of those values. A section already on a page keeps its own layout. Creating the site still goes through the same brand and per-type default writes as applying a kit look. `list_site_kits` is 4,211 bytes once Riverside's summary also carries Haven's fonts and shape, so that cap is the measured size.
- **Numbers layouts.** A Numbers section takes `layout`: `boxes` (tiles, and the default), `plain` (large figures with a rule between them and no boxes) or `band` (the section is the accent colour, and the figures use the accent text colour). A page that omits `layout`, or sets `boxes`, renders the same HTML as before. Plain and band share the class `stats-open`, and the rule colour is one custom property that the band overrides, so the sheet is 919 bytes. It is emitted only for `plain` or `band`. The block allowance is 20,050 and the page cap is 122,892; the 19-byte spare stays. The value stays before its label. `.sk-flat` cannot clear the tiles, so the sheet does. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each layout.
- **Official plugins.** gift-tiers and match-thermometer are 1.1.2. team-grid and testimonials are 1.0.4. Each `sitebuilder` range is `>=0.1.0 <0.4.0`, so a 0.3.x install accepts them. Templates, CSS and block versions are unchanged. An install that already has the previous packages installs these from Settings › Plugins. Signing and publishing stays with the maintainer.
- **Page render.** The sanitiser's check for a URL inside a raw CSS value walks the value once. The old search backtracked, so a long custom property took about a second at 32KB, and the worst-case page (every sheet, every reserve full) spent about 2.3s there. Published HTML is unchanged.
- **Plugin class bindings.** A plugin template may set `class` to a literal prefix plus one choice, `class="layout-{{layout}}"`, when `layout` is an enum on the block and every option is a class token (letters, numbers, `_`, `:` or `-`, 1 to 64 characters). The prefix plus an option is refused when it contains `javascript:` or `vbscript:`, the same as a literal class. The published class is the prefix plus the chosen option, escaped like any other attribute. A class that is only a binding is refused, because the prefix is required. Two bindings, a text field, a setting, or an option that is not a class token are refused when the package is checked. The error for a bad option names the field and the option. Existing plugin templates are unchanged.
- **Plugin publish:** the release notes name both plugin trees, the public catalogue and the demo golden's copy.
- **Positioning.** A direction note for agreement before design: the AI builds the site, and Skewstone keeps it good for years. It records the split between assistant personality and site voice. No product behaviour changes.
- **Pricing.** A Pricing section takes `layout`: `plans` (up to four offers in the existing tiers grid, and the default) or `list` (up to 24 prices, name then price). A price is the text the person gave, including VAT wording, and is never calculated. A highlighted price needs a tag in words; a default tag would put words the person did not write on the page, and colour is extra. Plans highlight at most one. Plans reuse `.tiers` and `.tier`. Both layouts share `.price`, and the mark colour is one custom property that a highlighted item overrides, so the plan ring and the list's dotted leader are written once. The leader is an empty pseudo-element. The layout picker draws `plans`. `list` reuses the existing list drawing. The sheet is 1,306 bytes (the draft was 761), emitted only when a page has a Pricing section. A price list and a feature list use the shared `.sk-list` primitive, so the sheet does not add a list reset, and it does not restate `.tier`, `.tier-body`, `.tier-amount` or `.eyebrow`. The block allowance is 27,397 and the page cap is 130,239; the 19-byte spare stays. It is not in the all-blocks golden. Home, Standard and Campaign allow it, and a saved full library gains it on read. Story does not. It stays under Lists. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each layout.
- **Published-site quality.** The CI job no longer has a publish step, a port, an environment variable and a URL list for each kit. `scripts/site-quality-serve.ts` reads `SITE_KITS`, publishes every starter, and also serves the seeded Riverside demo and the default-theme Lumenvale site. It writes `.data/site-quality/manifest.json` (`kit`, `origin`, `paths`, `lighthouse`). Lighthouse and the published-page axe run read the manifest. Paths come from the kit. Adding a kit does not edit the workflow. `npm ci` in every job stops after 10 minutes, so a hung install fails before the job timeout. npm caching was already on.
- **Questions and answers in columns.** A Questions and answers section takes `layout`: `accordion` (questions that open one at a time, and the default) or `columns` (every answer visible). A page that omits `layout`, or sets `accordion`, renders the same HTML as before. `columns` is a `dl`: the question is a `dt` and the answer is a `dd`. The two columns are the shared `.sk-c2` primitive, so the new sheet does not repeat that grid. The sheet is 248 bytes (the plan draft was 161) and is emitted only for `columns`. The block allowance is 26,091 and the page cap is 128,933; the 19-byte spare stays. There is no FAQPage structured data on either layout. Glass still hooks accordion `details` and does not hook the columns list, which is open text with no card surface. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each layout.
- **Rich text quotes (#112).** A quote is a `blockquote` node of paragraphs. The inspector Quote control and `insert_rich_text` lines starting `> ` write the same node. Published HTML is `<blockquote>` inside prose, with a left rule only on pages that contain one. Older documents still validate. The block allowance grows by that sheet (160 bytes), and the spare under it stays 19.
- **Riverside uses Haven's look.** The public demo's brand, theme and per-type defaults are Haven's, the same object a person loads with Start from a kit. Pages, the header and the footer stay the pantry's. The showcase theme and the one-line `--font-serif` rule are no longer on this site.
- **Sample content check.** Publishing a page warns when a section still has sample content from a site kit. The warning names the section and the reason: starter text, a sample embed, or a placeholder figure (`TBC`, `£—`, a figure that is only `—`, "Sample quote", or "Name Surname"). Starter text is a hash of the section type and props. Media ids, embed ids, `@adminUrl`, other generated ids, and dates from the build clock are left out of the hash, so two sites made from the same kit match. Nothing is stored on the section. The warning does not stop the publish. The builder and an agent token get the same warning from `publish_page` and `run_checks`, and the builder jumps to the section. `TBC` remains a blocking placeholder check, so Publish anyway and `overrideReason` are unchanged. The phrases live in `KIT_PLACEHOLDERS`. A new kit uses those phrases.
- **Settings › Users:** each person's role control has an accessible name (`Role for <name>`), so a screen reader can say whose role it changes (#106).
- **Showcase theme.** The sheet no longer copies radii, type scale, spacing or shadow. Those are the showcase shape: round corners, pill controls, a lifted shadow, airy sections, display type, heavy headings and plain photos. New heroes start at medium, which is the old unsized hero height, and new numbers start plain. The sheet keeps the 18px body, the flat warm and card bands, the dark banner, the hero scrim, serif accent numbers, cards that lift with an arrow link, the offset photo frame, the gallery columns, the large quote, the plus-and-minus questions, the radial closing band, and the words "of the goal" on a match block. It is 4,082 bytes, 4,027 once sanitised, and that is the allowance. The page cap is 124,190. The block allowance stays 27,397. Choosing Showcase on Brand and Design writes that shape and offers those defaults, the same fields an agent writes with `edit_brand` and `set_component_style`. Riverside uses this shape and these defaults. Haven uses the default theme. Corners are 28/20/18 rather than 22/18/16, the shadow is the lifted token, section spacing is the airy clamp, and the display scale replaces the old showcase clamps. Numbers use the plain layout, so they stack on a narrow screen and take that sheet's figure size. The banner type, the footer gold line, the gift-tier hover and the giant match percent are gone. The match line still says "of the goal". Migration `0018_showcase_shape.sql` writes that shape onto the current draft and the published brand of a site whose theme is showcase and whose shape fields are unset. A site that already set any shape field is left as it is. Page sections are not changed. It runs in each site database: site #1 when the builder starts, and every other site when that site is opened. A second run changes nothing.
- Sidebar group labels and the Add-panel section counts meet contrast. The page preview can be focused, so the keyboard can scroll it.
- **Site kits.** Riverside and Lumenvale are plain data in `shared/kits` (`version: 1`). Creating either site reads that data, so the old seed copies are gone. A picture is named with `@key` and resolved when the site is created. The credit stays on the media entry. Per-type defaults are part of the format; these two kits leave them empty, matching the sites as they are today. The published pages are unchanged. The same operations create them.
- **Superseded testimonials and team plugins.** The official testimonials and team-grid packages were marked superseded at 1.0.3. Their `describe` is "Superseded by the core Testimonials section" and "Superseded by the core Team section". The repository HTML listing repeats each block's describe. The signed index has no text field. A page that already uses a plugin section renders the same plugin markup and the same plugin CSS. The block version stays 1. The recipe `convert-plugin-section` copies the plugin section into the core section at the same place, copies section CSS when there is any, and removes the plugin section, in one draft. One undo puts the plugin section back. Signing and publishing the packages stays with the owner. The private key is not in this repository.
- **Team.** A core section for real people the person named. `layout` is `grid` (photos, names, roles and short bios; the default), `list` (a directory) or `names` (names and roles only; photos and bios stay stored and are not shown). Each person needs a name and may have a role, a photo, a short bio and a link. The sheet is 845 bytes (the plan draft was 259), emitted only when a page has a Team, so the block allowance is 20,895 and the page cap is 123,737; the 19-byte spare stays. Square photos, round portraits and the single column stay on the shared primitive sheet. Grid and list put each name in a heading. The official team plugin stays installed as `team-grid/Team`. A person adds it in the editor and an agent adds it with `add_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each layout.
- **Testimonials.** A core section for real quotes, with permission: a grid (`cards`, the default), one large quote (`feature`) or a wrapping row (`strip`). Each quote is a `figure` with a `blockquote` and a `figcaption`, and an optional photo uses the shared avatar. Feature takes exactly one quote. A person sets this in the inspector and an agent sets it with `add_component` and `edit_component`. Both are drafts and can be undone. The sheet is 783 bytes (the draft was 446), emitted only when a page has the section, so the block allowance is 21,678 and the page cap is 124,520; the 19-byte spare stays. Home, Standard and Campaign gain it on read. Story does not. The official testimonials plugin stays installed and is a different section. `sitebuilder://guide/design` names each layout. Never invent a quote or a name.
- **Text and image styles.** A Text and image section takes `style`: `contained` (the photo in the column, and the default), `bleed` (the photo runs to the edge of the screen) or `overlap` (the copy sits on a card over the photo). Left or right stays `layout`. A page that omits `style`, or sets `contained`, renders the same HTML as before. Bleed and overlap share the class `split-open`. The pull and the photo radius are custom properties that overlap sets, and the card fill is the existing `.sk-fill` surface, so the sheet is 1,203 bytes (the draft was 510). It is emitted only for `bleed` or `overlap`. Bleed sets `overflow-x: clip`, so the full-viewport photo cannot scroll the page sideways. The overlap card uses the surface colour and the ink colour, including inside a dark section. The block allowance is 25,843 and the page cap is 128,685; the 19-byte spare stays. The glass hook stays the photo inside `.split`. A person sets this in the inspector and an agent sets it with `edit_component`. Both are drafts and can be undone. `sitebuilder://guide/design` names each style.
- **Timeline.** A core section for an ordered list. `layout` is `steps` (numbered, and the default), `milestones` (a line of dates) or `agenda` (programme rows, up to 24). Steps and milestones take 2 to 12 items. The markup is an `ol`. In steps the number is in the page, with `aria-hidden="true"`, because the list already announces the position. It is not a CSS counter. A link is checked the same way as other links. Steps and milestones share `timeline-line`, and the mark size is one custom property that milestones overrides, so the sheet is 1,073 bytes (the draft was 955). Agenda reuses the shared list, rule, head and text-link styles. The sheet is emitted only when a page has a Timeline. The block allowance is 22,751 and the page cap is 125,593; the 19-byte spare stays. Home, Standard and Campaign allow it, including a page type saved with the previous full library. Story does not. It is not in the all-blocks golden. There is no glass hook. A person adds it in the inspector and an agent adds it with `add_component`, `edit_component` or `create_pages`. Both are drafts and can be undone. Only dates and events the person gave. `sitebuilder://guide/design` names each layout.
- **Tracking presets (#115):** Settings › Tracking takes Matomo (https address and site id), Umami (https address and website id) and Fathom (site id). Each is a `tracking.scripts` entry, so a person and a token set it with the same `update_settings` op. Matomo waits for consent. Umami and Fathom do not use cookies and load straight away. The page CSP allows only the hosts that provider's script calls.

## v0.2.0 (2026-12-13)

Self-hosting without Cloudflare, install-wide backups, tokens that mint tokens, consent that starts denied, owner
choices where there used to be hard blocks, and the same writes for a person and a token.

- **Block API:** additive. New core sections `StripeDonation`, `CustomHtml` and `ContactDetails` (#110).
  `ContactDetails` has an optional heading, address, phone and email, and a list of opening-hours rows. It renders
  with an `<address>` and an opening-hours table. Existing block schemas and versions are unchanged. Plugins must
  declare a core range that includes 0.2.x, such as `>=0.1.0 <0.3.0`. A plugin whose range stops at `<0.2.0` is
  refused at install and disabled on boot.
- **Official plugins:** gift-tiers and match-thermometer 1.1.1, team-grid and testimonials 1.0.2, with the wider core
  range. An install with the old ones installs the new ones from Settings › Plugins. The signing key rotated: new
  packages are signed with `163f93187b8d9a6e`. Key `94a55397b13824c3` stays, so packages already published still
  verify. Both private keys stay outside the repository.
- **Self-host without Cloudflare (#120):** Cloudflare Access is optional (set both Access settings or neither). Optional
  Caddy service for automatic HTTPS (`docker compose --profile https up -d`, with `proxy-real-ip.conf`),
  `deploy/quickstart.sh`, and a VPS guide. Optional TOTP two-factor sign-in on Your account, with recovery codes and
  `npm run reset-2fa`; the public demo never asks for a code. `/account` and `/sections` render in the browser, so a
  direct link no longer bounces to sign-in.
- **Two-factor reset and the backup key (ADR 0032, ADR 0005, ADR 0029):** an admin cannot reset an operator's
  two-factor sign-in, in the builder or over MCP. An equal role can, the same as minting a token, and an operator can
  reset an admin. Resetting your own stays refused. Minting a token for someone else, resetting two-factor sign-in,
  and creating the backup key are authorized by the token's role on the site in the URL, the same as a session.
  Owners narrow with the deny rules they already set. The server does not ask for a second confirmation.
  `reset_user_totp` (`manage_users`) and `create_backup_key` (`manage_backups`) are shared ops. An admin token can
  reset someone else's two-factor sign-in and can create the backup key; a publisher is forbidden the same way as a
  publisher session. On a multisite install the call uses the person's role on the site in the URL. The backup key is
  returned once, as in Settings, and the audit log stores the fingerprint only. Both stay exempt from undo. They are
  not in the default `tools/list`; `list_ops` and `call_tool` reach them.
- **Consent (#102):** Google Consent Mode starts as denied before any Google tag, and a small built-in banner
  (Accept or Reject, plus a Cookie settings footer link) shows when GA4 or Tag Manager is set and Cookiebot is not. Tags
  wait for Accept. Owners can load them early with consent denied (`tracking.tagsBeforeConsent`) or turn the
  banner off (`tracking.consent: none`). An existing site with GA4 or Tag Manager shows the banner once it is republished, and
  its tags then run only for visitors who accept.
- **Owner choices (#103):** publish checks have levels (block, warn, off) in Settings › Checks and code, and a stopped
  publish can go out with Publish anyway and a reason in the audit log. Optional Custom HTML section and head snippet
  (off by default), extra tracking scripts with a consent category, `@layer`, `@scope`, `@page` and uploaded WOFF2
  fonts in site CSS, visitor scripts in plugins after a trust confirm (admins can confirm external origins at install),
  PDF and office documents as downloads, and video size as a setting (default 50 MB, at most 500 MB).
- **Embeds (#121):** Forms and embeds has its own screen. New presets are Vimeo, Google Maps, Calendly, Mailchimp
  and Eventbrite (iframe only, no third-party script). A generic sandboxed https iframe works on hosts the owner lists
  (`choices.embedHosts`) or any host with `choices.embedAnyHost`. A page's `frame-src` only gains the origins of embeds
  it uses.
- **Stripe donation section (#122):** amount buttons that are plain links to the owner's own Stripe Payment Links on
  `buy.stripe.com` or `donate.stripe.com`. No keys, no Stripe API calls, no script, no CSP change.
- **Tokens (ADR 0018 amendment, ADR 0031, #101):** an admin or operator token can `create_token` and `rotate_token`
  (REST `/agent/v1/manage/tokens/create` and `/rotate`) and gets the secret once, never above its own rights.
  Minted tokens expire after 90 days by default. `invite_user` takes `active: true` for an account that can own a
  token at once (no password, no invite email). All audited with the acting token. Run such agents on a provider
  that does not train on chats and keeps minimal data. Admins can no longer make or rotate an operator's token.
  Settings, Users and Account still call `GET` and `POST /api/v1/users/:id/tokens`. Those routes now invoke the shared
  ops. `issue_user_token` and `list_user_tokens` are gone. A person still lists and issues their own tokens; an admin
  still does it for someone else. The secret is still not written to the audit log. A token is stored with its person
  in `install.db`. Each site file keeps a stub row so its foreign keys hold. Existing tokens move the first time their
  site file is opened: same secret, rights, rules, limits and state. The move is idempotent and never overwrites, so a
  restored older site file cannot bring back a revoked token. Importing a standalone install brings its tokens from
  its `install.db`. A token acts on the site in its address (`/agent/s/<slug>/…`) with its owner's role on that site,
  as their session does: an operator everywhere, anyone else where they have an active membership. A token can be
  limited to a list of sites (`site_ids` on `create_token` / `update_token`, `siteIds` in the builder API). A token
  made for someone else always has a list, and its maker needs token-management rights on every site in it; rotating
  someone else's unlimited token fixes its list to the sites it reaches then. A token cannot change its own list, and
  one it mints stays inside it. `list_tokens` on a site shows the tokens that work there. Tokens moved from before this
  change stay limited to their site, so nothing gains reach. **Breaking:** a valid token on a site its owner cannot
  open, or that it is not limited to, now gets `403 forbidden` saying which, not `401`. An unsigned request could
  already tell an existing site (401) from an unknown one (404), so this reveals nothing new. Single-site installs are
  unchanged, except that a token whose owner has no role and is not an operator gets `403` instead of `401`.
  `update_token` is snapshot-undoable. Undo restores prior name, access, rules, expiry, IP allow list, limits and
  paused/active status through the same service; it refuses if the token was revoked or rotated since, and it never
  un-revokes.
- **Invite undo:** `invite_user` is snapshot-undoable while the invite is still unaccepted. Undo deactivates via the
  same path as `update_user` and invalidates invite links; the email already sent is not recalled. After they accept
  — or sign in, for an `active: true` account — undo refuses (deactivate with `update_user` instead). Re-inviting the
  same email reuses the deactivated row.
- **Backups (ADR 0028, #100):** one install-wide backup per night (install.db plus every site's database and media
  originals) into a local folder with a manifest and SHA-256 checksums. Settings › Backups sets the folder, optional
  encryption with a dedicated backup key (shown once), and lists every run as ok, failed or skipped; admins see a banner
  when a run fails. `npm run backup -- run|status|verify|restore`. Restore checks the secret key and needs
  `--backup-key-file` for encrypted backups. Removed: S3 upload, `.sbk` archives and `scripts/restore.ts`.
  `update_backup_settings` is the same op over MCP and writes a snapshot.
- **Liquid Glass (ADR 0027):** an admin-only, per-site toggle (off by default) puts real refraction glass on buttons,
  cards, the header, Numbers strip, donation box, Gallery photos, Testimonials, FAQ items, Gift tiers, photos in
  TextAndImage and StoryBeforeAfter, the logos and the phone menu. Per-type on/off and tint live in Sections; a section
  can opt out with `--sk-glass: off`. User CSS always wins. Off pages are byte-identical. No CSP change. Kill switch:
  `SITEBUILDER_GLASS=off`. `scripts/republish.ts` now loads enabled plugins first.
- **Builder:** a public design preview page at `/showcase` (Vue port of Liquid Glass, vendored tarballs under
  `vendor/liquid-glass/`, ADR 0026), served at showcase.skewstone.com with a banner saying the content is fictional.
  The builder page declares `lang="en"` (#118, thanks @francis-r-code).
- **Plugin scaffold:** a new package's description reads "An acme note", not "A acme note" (#117, thanks @Tejaa11).
  `create-skewstone-plugin` is 0.1.1 in the repo and is published separately; the npm 0.1.0 still writes a `<0.2.0`
  range.
- **Published pages:** pages emit `og:description` when the page has a description, and `twitter:card`
  (`summary_large_image` when there is a social image, otherwise `summary`). The home page carries `Organization`
  JSON-LD with the site name, plus the site address (`url`) and the brand logo (`logo`) when the site has an origin.
  Other pages carry none, and the CSP is unchanged.
- **Security headers:** the shipped public nginx, multisite edge and demo public site send
  `Strict-Transport-Security: max-age=31536000` (no `includeSubDomains`, no `preload`; only on requests that arrived
  over TLS) and a `Permissions-Policy` that turns off camera, microphone, geolocation, payment, USB and other powerful
  features. `frame-ancestors 'none'` is no longer in the page CSP `<meta>` (browsers ignore it there). The release
  `csp.map` and those same servers send it as an HTTP header, with `X-Frame-Options: DENY`.
- **Repo:** GitHub Actions CI runs typecheck and unit tests, API tests, e2e, and a published-site quality job
  (#104, [docs/releasing.md](docs/releasing.md)). The quality job builds the Riverside demo golden, serves the static
  release, and runs Lighthouse CI (mobile, 3-run median) plus axe (serious/critical) on home, about, stories and
  give-food. Axe still runs when Lighthouse fails, and both report artifacts upload. PR and bug templates are in the
  repo. Corrected stale claims in the README and docs.
- **Faster images (#119):** AVIF renditions use effort 2, about six times faster to encode, with files roughly 5 to 8%
  larger. Uploads on real installs speed up too.
- **Compose (#123):** the optional Caddy service no longer makes `PUBLIC_HOST` and `BUILDER_HOST` required for every
  install.
- **Breaking: no `?tools=` groups.** Any `tools` query on an agent address is `400 validation_failed`. That includes
  `all`, a former group name (`content`, `site_admin`, `design`, `plugins`, `site_ops`), and an unknown name. No
  client config in [how-to/connect-mcp.md](docs/how-to/connect-mcp.md),
  [tutorials/first-page-with-mcp.md](docs/tutorials/first-page-with-mcp.md), or the docs site uses one. Claude Code,
  Cursor, ChatGPT, claude.ai and Grok connect to `/agent/mcp` with no query. Discovery is the default `tools/list`
  (`get_site`, `list_ops`, `describe_op`, `load_tools`, `call_tool`) and `load_tools` by name. `list_ops` still filters
  its index with `group`. An empty query is the same as omitting it. Before this, an unknown name was ignored and the
  connection still listed the content group. With a signed-in token, `tools/list` uses the same `canCallOperation`
  predicate as `list_ops` and `load_tools`, so a publisher does not see admin schemas they cannot call. Invoke still
  re-checks. `call_tool` is in the default list and runs any tool by name, with the same access check as a direct
  call. The server advertises `tools.listChanged: false` and does not push new tools mid-session.
- **Breaking: `load_tools` takes tool names, not groups.** Pass `names` (1 to 8 tools this task will call). A `groups`
  argument, an empty call, or more than 8 names is `validation_failed`. The reply does not register tools. `call_tool`
  runs a tool the client did not list. `FULL_TOOL_LIST_TOKENS` (110,000) is gone. The budget check is the default
  tools/list plus the largest `load_tools` reply.
- **Breaking: MCP inputs are snake_case, including nested objects.** That covers `update_settings.patch.*`,
  `update_token` rules and limits, and `define_page_type.rules.*`. Stored JSON and builder PATCH bodies stay
  camelCase; `mcpSnakeSchema` maps at the boundary. Preview-link GUI and MCP schemas are one snake_case schema
  (`subject_type` / `subject_id`); builder HTTP and ShareLinks adapted. Callers send snake_case nested keys.
- **Agent context budget.** A normal connection loads at most 128,000 tokens: server instructions (2,000; the text is
  2,488 characters, was 8,579), the default tools/list (8,000), one `load_tools` reply (18,000), guides and recipes
  (18,000), rules (10,000), behaviours (8,000) and soul.md (13,000 tokens, 39,000 characters, comments not counted).
  Headroom is 51,000. The loop, the edit reply, finding content, self-check, preview links and the recipe list live
  in `sitebuilder://guide/overview`. The ground rules stay in the essentials and in that guide. Edit tools point at
  the overview for the reply shape. The rules budget stays at 10,000 tokens, sized for the largest deny-rule payload.
  Shared tool text that was repeated on every schema (the reason field, the draft-effect line, the manage-tool
  permission line, and the long placeholder ids) is shorter.
- **`get_site` no longer repeats the rules.** The five `good_practice` suggestions (1,117 characters) duplicated the
  server instructions, the content-model guide, or the tool that owns the fact (`edit_component`, `write_secret`,
  `update_token`, `set_block_css`, `edit_brand`). `good_practice` keeps the reminder that nothing there is enforced.
  `start_here` points at `sitebuilder://guide/overview` (354 characters to 81). The visible guidance goes from 1,615
  characters to 225. `update_token` says a token cannot change its own site list.
- **Agent instructions match the role (ADR 0005, ADR 0029, ADR 0031, ADR 0032).** The text every connection loads no
  longer says there is a list nobody may do, that every edit is a draft, that undo covers anything that went live, or
  that only a person can make a token. `get_site` names the prompt `take_a_link_down`. Section CSS is the same right
  as editing the section (`page.edit`). A one-time secret is handed to the person who asked.
- **Page OT stays GUI-only (ADR 0033).** `apply_page_ops`, `undo_page_op` and `list_page_ops` stay the editor's live
  transport, a deliberate exception to ADR 0005 parity. The AI writes the same drafts with the block-edit ops
  (`add_component`, `edit_component`, `move_component`, `remove_component`, `set_block_css`, `set_page_details`), which
  call the same `applyPageOps` and are undoable as content changes. `create_page` and `create_pages` set the parent
  when the page is created.
- **MCP `set_page_details` matches chat.** One change schema covers both. MCP takes `parent_id`, `image` and
  `canonical` (snake_case through `mcpSnakeSchema`); chat still sends `parentId`. Both write through `applyPageOps`,
  so the draft is undoable. A page cannot sit inside itself, the parent must be on this site, the canonical URL must
  be https, and the social image must already be in this site's library. Needs `page.edit`, the same as chat. A
  read-only token is forbidden.
- **Review stubs and approval-era settings are gone.** `review_approve_removed` and `review_send_back_removed` are
  deleted, with their routes (`POST /api/v1/reviews/:id/approve` and `.../send-back`). Nothing in the builder called
  them. They always returned `invalid_state`. Publish the page, site part, brand or page type. `workflow.selfApproval`
  is gone from site settings and PATCH schemas, and `review_requested` is gone from agent alert event enums. Old
  stored JSON and old PATCH bodies are stripped on read so they do not crash; the values are never written back.
- **Every write undoable (ADR 0029):** mutating registry ops declare `draft`, `snapshot`, or `exempt` undo. Manage
  writes that needed it now record snapshot changes and restore through the normal publish path; `describe_op`
  returns each mutating tool's `undo` kind (and exempt reason). Admin undo is `admin_undo_change`
  (`admin_undo_agent_change` alias kept). Credential-revoking and irreversible ops stay audited and exempt.
- **Publish undo (ADR 0029):** `publish_page` and `publish_site_part` are shared ops. A session and a token get the
  same snapshot: the prior live version, or not live. `undo_change` restores that version, or takes a first publish
  offline, and refuses if a later publish overwrote it. Draft edits are not a content change. If the caller already
  has one open content change that includes the target, Publish sends that change and does not also write a snapshot.
- **Page delete undo:** `delete_page` is snapshot-undoable (same pattern as media). Undo restores from the bin; if
  the page was live at delete and its path is free, that sealed version goes live again without publishing later
  draft edits. If the path or parent is taken, it comes back as a draft at a free address (`moved: true`) and stays
  offline. List the bin with `list_pages` (`deleted: true`). Removed the separate `list_deleted_pages` and
  `restore_deleted_page` tools (builder bin Restore undoes the delete change).
- **Page briefs on MCP (ADR 0005, ADR 0029):** `start_page_brief`, `get_page_brief`, `answer_page_brief` and
  `build_page_brief` are shared ops (`page.edit`). A publisher token runs the same interview and gets the same draft
  page as a publisher session. A principal with no content role is forbidden the same way on both. Start and answer
  are exempt: a billable interview, nothing published. Build does not add an undo of its own. A build is a
  `create_page` content change (discard bins the page; undo after publish takes it offline, and a later publish
  blocks that undo). A saved page type is a `define_page_type` draft (undo applies only to a later
  `publish_page_type`, and does not remove the page). Builder Publish sends that change.
- **Page history on MCP (ADR 0005, ADR 0029):** `get_page_version`, `checkpoint_page` and `restore_page_from_bin` are
  shared ops. A publisher token reads a version, saves a checkpoint and restores a binned page the same way a
  publisher session does. A principal with no content role is forbidden on both with the same error.
  `get_page_version` is a `page.read` read. `checkpoint_page` is exempt: it seals a named checkpoint and does not
  change the live page or write a change row. `restore_page_from_bin` sits with `delete_page` (`manage_pages`, site
  ops) and is exempt because it undoes the `delete_page` snapshot. `undo_change` does not cover bin restore: it only
  undoes a change the caller owns, and this op finds the snapshot from the page id for anyone with
  `page.restoreFromBin`.
- **Publish records on MCP (ADR 0005, ADR 0029):** `list_reviews`, `get_review` and `add_review_comment` are shared
  ops. An editor token sees every publish record, the same list and the same record as an editor session. A publisher
  sees and can comment on their own, and is forbidden on someone else's, with the same error as a publisher session.
  A principal with no content role sees only their own records on both. `add_review_comment` is exempt: a comment
  does not change the published page and writes no change row.
- **Site parts by id on MCP (ADR 0005, ADR 0029):** `list_site_parts`, `get_site_part_doc`, `list_site_part_versions`
  and `edit_site_part` are shared ops. `get_site_part` stays the read by kind and key. The id read is the builder
  document, including the revision a save sends back. An editor token replaces a whole draft the same way an editor
  session does. A publisher is forbidden on both, with the same error. `edit_site_part` is the draft pipeline: it
  does not open a content change. `add_menu_item`, `set_header`, `set_footer` and `set_banner` stay the one-field
  edits inside a content change.
- **Media on MCP (ADR 0005, ADR 0029):** `get_media` is a shared read (`page.read`). `list_media` does not return
  crops or which pages use the file, so the inspector is its own read. A publisher token sees the same file, crops
  and usage as a publisher session. A principal with no content role is forbidden on both, with the same error.
  `update_media` is gone. The builder saves alt text with `set_alt_text` and a focal click with
  `set_media_focal_point`. The click sends pixels, so the stored point is the pixel that was clicked. MCP still sends
  a percent. A request that sets both writes two snapshots. Both are `mediaMetaUndo`. `approve_media_crop`,
  `suggest_media_alt` and `suggest_media_alt_batch` are shared ops (`media.upload`). A publisher token can store a
  crop and request suggestions. Crop undo is snapshot. Suggestions are exempt (a model call, nothing stored).
  `crop_media` stays chat-only: it asks a person to adjust a rectangle and does not save one. The builder still omits
  `reason`.
- **Builder lists and settings on MCP (ADR 0005, ADR 0029):** `list_templates`, `list_template_versions`,
  `list_component_styles`, `plugin_catalog`, `embed_screen`, `archive_embed`, `accept_memory`, `get_agent_alerts`,
  `test_agent_alerts`, `list_ai_models` and `install_plugin_archive` are shared ops. Each is the builder screen, not
  a twin of `list_page_types`, `list_components`, `list_embeds` or `list_plugins`. A token and a session with the same
  role get the same result. A principal with no content role is forbidden on both, with the same error.
  `plugin_catalog` and `accept_memory` have no role gate: any signed-in person can open the section picker, and a
  person can accept their own note (a site note still needs an admin, inside the handler). `archive_embed`,
  `accept_memory` and `install_plugin_archive` snapshot. `test_agent_alerts` is exempt (it only queues a test
  delivery). A plugin archive is multipart in the builder and base64 on MCP, the same split `upload_media` uses.
- **Sites and domains on MCP (ADR 0005, ADR 0031):** `list_sites` and `create_site` are shared ops. `list_sites`
  returns the owner's site switcher list, exactly as the builder shows it (every site for an operator, empty without
  multisite), even for a token limited to some sites. `create_site` is for operators only, as in Settings, Sites; its
  rule action is `operator`, and it is exempt from undo. The new site's first admin is the token's owner, and an
  operator's unlimited token works there at once. The builder's `POST /sites` calls the same op. `list_domains` and
  `change_domain` are shared admin ops (`settings.manage`). An admin token can list and change this site's addresses;
  a publisher token is forbidden the same way as a publisher session. Confirm and fail stay operator-only for a
  person and a token. `change_domain` is exempt from undo (DNS and the edge config). MCP takes an audit `reason` and
  `fail_reason`; the builder still sends `reason` as the failure note and no audit reason.
- **Changes, audit and soul on MCP (ADR 0005):** `list_agent_changes`, `get_agent_change` and `preview_agent_change`
  are shared reads (`settings.manage`). An admin token sees the same change list, the same change and the same
  preview as an admin session. A publisher is forbidden on both, with the same error. `list_agent_audit` is the audit
  log, the same events for an admin token and an admin session. `agent_presets` is a shared read for anyone who may
  manage settings. `get_soul`, `list_soul_proposals`, `approve_soul_proposal` and `reject_soul_proposal` are shared
  admin ops. An admin token can read the full personality and decide leftover proposals. Approve and reject stay
  snapshot-undoable. MCP takes `current_hash`; the builder still sends `currentHash` and no `reason`.
  `admin_undo_change` is a shared manage op: an admin token can undo another principal's published change; a
  publisher is forbidden the same way as a non-admin session. The builder route calls the shared op.
- **In-app notifications on MCP (ADR 0005):** `list_notifications` is a shared read. A token sees the same bell rows
  as a session for that person. There is no role gate.
- **Preview links for tokens (ADR 0030):** `create_preview_link`, `list_preview_links`, `preview_links_status`,
  `revoke_preview_link` and `revoke_all_preview_links` are ordinary registry ops on MCP and `/agent/v1`, authorized by
  role only (same as a session). ADR 0022 D3 (people only) is superseded.
- **Agent naming:** registry ops accept chat and legacy aliases (`add_block` → `add_component`, and the rest);
  `publish_page_type` replaces `make_page_type_live` (alias kept); embeds use deny action `manage_embeds`; `get_job`
  sits in `site_admin` without a backups deny action.
- **Agent middle tier:** production `callOperation` is gone (tests use a helper), as is unused `findActiveAiSession`.
  Routes outside the HTTP allowlist remain invoke-only.
- **Docs truth pass:** README and design docs match the shipped product. AI and user parity
  ([ADR 0005](docs/decisions/0005-rollback-and-approval.md)), one `invoke` middle tier with thin adapters, every
  mutating write undoable ([ADR 0029](docs/decisions/0029-every-write-undoable.md)), validated blocks to static HTML,
  and MCP and the API as the primary way in. Removed stale approval, never-list, "agents cannot unpublish",
  "Cloudflare mandatory" and "AI never writes HTML" claims. Older ADRs are marked superseded where needed.
  Regenerated agent gateway tool docs from the corrected MCP recipes.
- **MCP contract and audits:** `tests/api/mcp-contract.test.ts` boots the built server and talks to `/agent/mcp` with
  the official `@modelcontextprotocol/sdk` client (Streamable HTTP and a real token). It checks `tools/list` against
  `OPERATIONS`, schema, example and snake_case gates, role-filtered `list_ops`, a forbidden error shape, happy-path
  read, draft, publish, undo and preview-link calls, and the instructions resource. The GUI-only table and the
  registry counts are generated from the live registries (`npx tsx scripts/audit-mcp-tools.ts`). `apply_page_ops`,
  `undo_page_op` and `list_page_ops` stay GUI-only because they are the builder's live OT transport. The GUI change-log audit classifies 88 builder
  writes against ADR 0029: 48 go through the shared op and write the right undo record, 0 are unclassified, 40 are
  documented exempt. `edit_site_part` autosave is the draft pipeline. `checkpoint_page` and `add_review_comment` are
  exempt. `discard_change` and `undo_change` are counted in the 48. Guard: `tests/gui-shared-op.test.ts` (the bypass
  list is empty, and a new unclassified GUI write fails).

**Upgrading (breaking for self-hosters):**

- `SITEBUILDER_ALLOW_NO_ACCESS` is gone. Without Cloudflare Access the builder now starts normally; setting only one of
  `SITEBUILDER_ACCESS_TEAM_DOMAIN` and `SITEBUILDER_ACCESS_AUD` still stops the start.
- Migration 0014 adds `component_settings.glass`. Migration 0015 adds a nullable `users.totp` column. Migration 0016
  copies `agent_changes` into `changes` and drops `agent_changes`. All three keep existing rows. `install.db` gets a
  `backup_runs` table on first start, and AI tokens still in a site file move into `install.db` the first time that
  file is opened. Back up first, as in [operations](docs/16-operations.md#upgrades).
- The builder's nginx upload limit rises from 30 MB to 500 MB (`client_max_body_size`). A video upload is read into memory,
  so a 500 MB upload needs about 500 MB of RAM; lower the video size setting if the host is small.
- Compose mounts `SITEBUILDER_BACKUP_HOST_DIR` (default `./backups`) at `/opt/skewstone/backups`. Create it owned by uid
  1000, mode 0700, or backups fail. The `SITEBUILDER_BACKUP_S3_*` variables no longer do anything.
- Plugin core ranges: see the Block API note above. Official packages at 1.1.1 and 1.0.2 have to be signed and
  published before an install can take them from the repository. The signing key for new packages is
  `163f93187b8d9a6e`.
- Agent clients: any `?tools=` query is refused, `load_tools` takes `names`, nested MCP inputs are snake_case, and a
  token on a site it cannot open gets `403` rather than `401`. See the notes above.

## v0.1.3 (2026-12-05)

Roles move into install.db, and every install gets one.

- **Block API:** no changes. Block schemas and versions are the same as 0.1.2. Plugins for core `>=0.1.0 <0.2.0`
  keep working.
- **Access:** every install (including a single-site one) gets an `install.db` on first start. People's roles and the
  operator flag live only there. Migration 0013 drops `users.role` and `users.is_operator` after copying any roles
  `install.db` does not already have, and backs up both files first. An upgrade from 0.1.2 keeps the same people and
  roles.
- **Builder:** the live-site link uses the site's primary address from install.db (a confirmed custom domain, otherwise
  the built-in one).
- **Public demo:** goldens and sandboxes carry install.db; the visitor is still operator of both demo sites. The demo
  host no longer serves the tunnel-only marketing, docs and plugins vhosts (those live on the public marketing host).

## v0.1.2 (2026-12-05)

Multisite reaches its contract step, and the public demo becomes a two-site install.

- **Block API:** no changes. Block schemas and versions are the same as 0.1.1. Plugins for core `>=0.1.0 <0.2.0`
  keep working.
- **Multisite:** import a standalone install as a site; site templates (Riverside, Lumenvale Group); a Domains screen
  (manual mode); canonical links and site addresses come from install.db.
- **Agents (breaking on multisite installs):** the un-prefixed `/agent/mcp` and `/agent/v1` answer 410 on a multisite
  install. Use the site-scoped `/agent/s/<slug>/mcp`; the Agents tab shows it. Single-site installs are unchanged.
- **Public demo:** a whole-install sandbox per visitor with Riverside (riverside.skewstone.com) and Lumenvale Group
  (demo.skewstone.com); the visitor is operator in their sandbox. Domains and new sites are locked. Deployed only from
  release tags with `deploy/skewstone/deploy-demo.sh`.
- Also: Sections screen and per-type site CSS, plugin settings pinned on releases, per-person AI tokens, site invites,
  automatic edge sync.
