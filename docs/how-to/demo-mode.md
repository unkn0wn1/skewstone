# How to run and maintain the public demo

**Type:** how-to. Decisions: [ADR 0020 addendum](../decisions/0020-addendum-public-demo.md) (sandboxes) and
[ADR 0023](../decisions/0023-demo-agent-door.md) (private agent door). The project's own demo host, its nginx
config and its deploy script are in the maintainers' private ops repository.

## What demo mode is

`SITEBUILDER_DEMO_MODE=1` turns a builder into a public demo:

- One shared, published sign-in (`demo@skewstone.com` / `skewstone-demo`; public on purpose).
- The demo is a whole multisite install with two sites: Riverside Community Pantry (`SITEBUILDER_DEMO_RIVERSIDE_HOST`) and
  Lumenvale Group, a corporate site with a news section (`SITEBUILDER_DEMO_CORPORATE_HOST`). The demo person is the install's
  operator, so both sites are in the site switcher.
- Each visitor gets their own sandbox: a file copy of the whole golden install (install.db, both sites' databases,
  media and published sites). Reset, or two
  hours idle, puts that copy back to the start. One visitor cannot see another's edits.
- Locked: plugin installs, domains, new sites, user changes, backups, secrets, mail, AI calls and AI settings, the public hostname,
  indexing. The agent gateway answers only on the private door (below).
- Sign-in is behind Cloudflare Turnstile. The demo refuses to start without `SITEBUILDER_TURNSTILE_SECRET_KEY`
  (`SITEBUILDER_TURNSTILE_DISABLED=1` is for local development only).

## Hostnames

There is no built-in domain. If any of these is missing, the builder refuses to start and `npm run demo:golden` refuses
to build. The same values have to be set for both, because the golden snapshot stores the hostnames.

| Variable | Meaning |
| --- | --- |
| `SITEBUILDER_SITES_ROOT_DOMAIN` | Parent domain. A built-in address is `<slug>.<this>`. The session cookie is set on `.<this>` when the request host is that domain or a subdomain of it. |
| `SITEBUILDER_ORIGIN` | Builder origin. Links in the golden snapshot point here. |
| `SITEBUILDER_DEMO_RIVERSIDE_HOST` | Public hostname of the Riverside site. It is not the site slug. |
| `SITEBUILDER_DEMO_CORPORATE_HOST` | Public hostname of the Lumenvale site. It is a custom domain: the label is a reserved slug, so it is not `<slug>.<root>`. |

A demo publish purges Cloudflare only when `SITEBUILDER_DEMO_CF_ZONE_ID` and `SITEBUILDER_DEMO_CF_TOKEN` are both set.
Otherwise the purge is skipped.

## Rebuild the golden snapshot

The golden snapshot is what every new sandbox starts from (pages, brand, plugins, media).

Run it in the demo builder, for example `docker compose exec -T builder npm run demo:golden`.

The build installs every entry of the signed catalogue copy in `SITEBUILDER_PLUGIN_REPO_DIR`, so publish the plugins
there first ([plugins-and-signing](plugins-and-signing.md)). Rebuild after a plugin release (so new visitors get the
new version) or a change to the demo's starting content. Back up the current golden directory first. Existing
sandboxes keep their copy until they reset.

## The hourly sweep

Run `npm run demo:sweep` in the builder once an hour, for example from a systemd timer or cron running
`docker compose exec -T builder npm run demo:sweep`. A live builder closes expired sandboxes itself; if its heartbeat
is stale, the sweep deletes them.

## The private agent door

The demo's MCP/REST gateway is reachable only on the owner's tailnet:

```bash
tailscale serve --bg --https=8446 http://127.0.0.1:8086
```

with `SITEBUILDER_DEMO_AGENT_HOST=demo-agent.internal` and
`SITEBUILDER_DEMO_AGENT_ORIGIN=https://<machine>.<tailnet>.ts.net:8446` in `.env`. A visitor makes a token in
Settings, Agents inside their sandbox; it names that sandbox, dies with it, expires within 24 hours, and is capped
(3 tokens per sandbox; 60 reads/min, 20 writes/min; 10 publishes/hour is the alert threshold, not a refusal; 20/day is stored and unused). Turn the door off with
`tailscale serve --https=8446 off`.

## Troubleshooting

- **"Complete the check, then sign in" with no checkbox:** check `GET /api/v1/demo/status` answers 200. A stale
  session cookie from a reset sandbox must be treated as signed out (fixed 3 Dec 2026, PR #41); a 503 there stops
  the Turnstile widget from loading.
- **Plugin sections vanish after a visitor publishes:** each sandbox must load its own plugins (fixed in PR #43).
