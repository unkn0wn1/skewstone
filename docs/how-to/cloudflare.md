# How to put Cloudflare in front of an install

**Type:** how-to. Hosting background: [08-hosting.md](../08-hosting.md). Public walkthrough:
[docs-site/guide/cloudflare.md](../../docs-site/guide/cloudflare.md).

Cloudflare is optional. Caddy can terminate TLS with no Cloudflare account ([docs-site/guide/vps.md](../../docs-site/guide/vps.md)).
This page is for an install whose public site and builder hostnames are already proxied through Cloudflare
(orange-cloud DNS, or a tunnel). Cache Rules apply only to proxied records
([Cache Rules](https://developers.cloudflare.com/cache/how-to/cache-rules/)).

Dashboard steps were checked on 19 December 2026 against the Cloudflare pages linked from the public guide.

## Cache published HTML

Published HTML is `public, max-age=0, s-maxage=86400`. 404 and 410 are `no-store`. Cloudflare
[does not cache HTML by default](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/), so those
responses come back `cf-cache-status: DYNAMIC` until a Cache Rule marks the public site hostnames eligible.

The builder hostname stays uncached. Builder HTML and the API are `private, no-store`. The Cache Rule must not match
the builder hostname, `/agent/`, `/api/`, `/oauth/`, or `/.well-known/`.

1. Zone > **Cache Rules** > **Create rule** ([dashboard steps](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/)).
2. **Custom filter expression** matching only public site hostnames, for example `(http.host eq "example.org")`. Add
   www, custom domains, and `<slug>.example.org` with `or`. Do not use `http.host contains "example.org"`: that also
   matches `builder.example.org`.
3. **Cache eligibility:** **Eligible for cache**.
4. **Edge TTL:** **Use cache-control header if present, use default Cloudflare caching behavior if not**
   ([settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)). That honours origin
   `Cache-Control`, including `s-maxage`.
5. **Deploy**.

A later `curl -sI https://example.org/` should show `cf-cache-status: HIT` (the first request is often `MISS`).
`DYNAMIC` means the rule is missing or not matching ([uncached responses](https://developers.cloudflare.com/cache/troubleshooting/investigating-uncached-responses/)).

## Purge on publish

Publish enqueues `purge_cache`. `server/services/cloudflare.ts` posts `{ tags: [...] }` to
`https://api.cloudflare.com/client/v4/zones/<zone>/purge_cache`. nginx sends `Cache-Tag` from the release
`cache-tags.map`. Tags are `<site id>:<tag>` (`shared/cache-tags.ts`).

The job purges by tag only. There is no fallback to URL, hostname, or purge-everything. Missing zone or token skips
the purge and publish still succeeds. A failed call retries with the job (default four attempts); 429 and 5xx are
also retried inside the purge call.

Purge by tag is on every plan, including Free, since April 2025
([changelog](https://developers.cloudflare.com/changelog/post/2025-04-01-purge-for-all/),
[purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/),
[purge by tags](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-tags/)). Free: 5 tag-purge
requests a minute, 100 tags per request. The job batches at 100 tags.

Set:

- `SITEBUILDER_CLOUDFLARE_ZONE_ID` in `.env` (domain Overview, API section:
  [find zone ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/))
- a token with **Zone, Cache Purge** on that zone only
  ([create token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/),
  [permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)): either
  `SITEBUILDER_CLOUDFLARE_TOKEN` or the `cloudflare_token` secret in Settings. The environment variable wins when both
  are set.

A demo install uses `SITEBUILDER_DEMO_CF_ZONE_ID` and `SITEBUILDER_DEMO_CF_TOKEN`. Token scope is also in
[15-security.md](../15-security.md#secrets).

## Skip bot checks on the agent and OAuth paths

[Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/) is on by default.
[Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/), Super Bot Fight Mode, and
Security Level managed challenges block plain HTTP clients. MCP clients, scripts, and the AI apps' servers call
`/agent/` on the builder. OAuth token calls use `/oauth/`. Connectors fetch `/.well-known/oauth-*` before they have a
token.

Create a custom rule ([dashboard](https://developers.cloudflare.com/waf/custom-rules/create-dashboard/),
[Skip action](https://developers.cloudflare.com/waf/custom-rules/skip/)):

```
(http.host eq "builder.example.org" and (
  starts_with(http.request.uri.path, "/agent/")
  or starts_with(http.request.uri.path, "/oauth/")
  or starts_with(http.request.uri.path, "/.well-known/oauth-")
))
```

Action **Skip**. Skip **Browser Integrity Check**, **Security Level**, and **All Super Bot Fight Mode rules** when
that product is on ([skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/)). Skip **User
Agent Blocking** if you use it.

**Bot Fight Mode cannot be skipped** by a WAF custom rule, Page Rule, Bypass, or Allow. It does not run on the
Ruleset Engine ([Bot Fight Mode limitations](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/),
[false positives](https://developers.cloudflare.com/bots/troubleshooting/false-positives/),
[interoperability](https://developers.cloudflare.com/waf/feature-interoperability/)). On Free, turn Bot Fight Mode
off for the builder hostname's zone, or put the builder on a separate zone or hostname whose zone has it off.

Cloudflare Access is a separate optional door. If Access is on, bypass `/agent`, `/oauth`, and `/.well-known` as in
[agent-gateway.md](../agent-gateway.md#cloudflare-access), and set `SITEBUILDER_AGENT_ACCESS=bypass`.
