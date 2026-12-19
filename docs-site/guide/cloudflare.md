---
title: Put Cloudflare in front
---

# Put Cloudflare in front

Cloudflare is optional. [Deploy on a VPS](/guide/vps) uses Caddy for HTTPS and needs no Cloudflare account. Use this page when the public site and the builder already sit behind Cloudflare (proxied DNS, or a Cloudflare Tunnel).

Two settings are easy to miss. Without them, published HTML is not cached at the edge, and MCP clients, scripts, and the AI apps' servers are challenged on the builder.

Dashboard labels below were checked on 19 December 2026 against Cloudflare's docs. Those pages:

- [Cache Rules](https://developers.cloudflare.com/cache/how-to/cache-rules/)
- [Create a cache rule in the dashboard](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/)
- [Cache Rules settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)
- [Default cache behavior](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/)
- [Origin Cache Control](https://developers.cloudflare.com/cache/concepts/cache-control/)
- [Cache Level (Cache Everything)](https://developers.cloudflare.com/cache/how-to/cache-rules/examples/cache-everything/)
- [Investigate uncached responses](https://developers.cloudflare.com/cache/troubleshooting/investigating-uncached-responses/)
- [Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/)
- [Purge cache by cache-tags](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-tags/)
- [All cache purge methods now available for all plans](https://developers.cloudflare.com/changelog/post/2025-04-01-purge-for-all/)
- [Create API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)
- [Find account and zone IDs](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)
- [API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)
- [Create a custom rule in the dashboard](https://developers.cloudflare.com/waf/custom-rules/create-dashboard/)
- [Configure a custom rule with the Skip action](https://developers.cloudflare.com/waf/custom-rules/skip/)
- [Available skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/)
- [Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/)
- [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/)
- [Super Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/super-bot-fight-mode/)
- [Handle false positives from Bot Fight Mode or Super Bot Fight Mode](https://developers.cloudflare.com/bots/troubleshooting/false-positives/)
- [Security features interoperability](https://developers.cloudflare.com/waf/feature-interoperability/)

## What you need

- The domain on Cloudflare, with the public site hostname and the builder hostname **proxied** (orange cloud). Cache Rules apply only to proxied records.
- Two names, as in [Install anywhere](/guide/hosting): the public site (`example.org`) and the builder (`builder.example.org`). Extra public hostnames (www, a custom domain, `<slug>.example.org`) count as public site hostnames.
- nginx still needs Cloudflare's real-IP file on the builder (`deploy/cloudflare-real-ip.conf`). See [Install anywhere](/guide/hosting).

When Cloudflare is the only door, firewall the host so only [Cloudflare's published ranges](https://www.cloudflare.com/ips/) can reach ports 80 and 443.

## Cache published HTML

Published HTML is `Cache-Control: public, max-age=0, s-maxage=86400`. Cloudflare [does not cache HTML by default](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). A response that is not eligible for cache is marked `cf-cache-status: DYNAMIC`, even when the origin sent `s-maxage=86400`. A [Cache Rule](https://developers.cloudflare.com/cache/how-to/cache-rules/) that marks the public site eligible is what lets Cloudflare honour that header.

The builder hostname must stay uncached. Builder HTML and the API are `private, no-store`. Do not put the builder hostname, `/agent/`, `/api/`, `/oauth/`, or `/.well-known/` on the public-site Cache Rule.

### Create the Cache Rule

1. In the Cloudflare dashboard, open the zone and go to **Cache Rules**.
2. Select **Create rule**.
3. Name it, for example `Cache published HTML`.
4. Under **When incoming requests match**, choose **Custom filter expression**.
5. Match only public site hostnames. For one site:

```
(http.host eq "example.org")
```

Add every other public hostname with `or`, for example `www.example.org`. Do not use `http.host contains "example.org"`: that also matches `builder.example.org`.

6. Under **Then**, set **Cache eligibility** to **Eligible for cache**.
7. Set **Edge TTL** to **Use cache-control header if present, use default Cloudflare caching behavior if not**. That is origin Cache-Control, including `s-maxage`. Leave Browser Cache TTL unset so browsers still see `max-age=0`.
8. Select **Deploy**.

Free plans allow 10 Cache Rules. Details: [Create a cache rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/), [Cache Rules settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/).

404 and 410 responses are `no-store`, so they stay uncached even with this rule.

### Check that HTML is cached

```bash
curl -sI https://example.org/ | grep -iE 'cf-cache-status|cache-control'
```

The first response is often `MISS`. A later response should be `HIT` (or `REVALIDATED` / `EXPIRED` after the edge TTL). `DYNAMIC` means the Cache Rule is missing, not matching this hostname, or Development Mode is on. See [Investigate uncached responses](https://developers.cloudflare.com/cache/troubleshooting/investigating-uncached-responses/).

The same request on `https://builder.example.org/` should stay uncached.

## Purge on publish

After a publish, Skewstone queues a `purge_cache` job. The job calls Cloudflare's purge API with cache tags. nginx sends `Cache-Tag` on published responses. Tags are per site (`<site id>:<tag>`), so one site's purge does not clear another site on the same zone. A page publish purges that page's tag. A header, footer, menu, or theme change purges `shell`. When site search is on, those purges also name `search`.

The code purges **by tag only**. It does not fall back to purge-by-URL, purge-by-hostname, or purge everything. If the zone or token is missing, publish still succeeds and the purge is skipped; cached HTML then stays until `s-maxage` expires. If Cloudflare rejects the call, the job retries (rate-limit and 5xx replies are retried inside the job as well).

Since April 2025, purge by tag is available on every Cloudflare plan, including Free ([changelog](https://developers.cloudflare.com/changelog/post/2025-04-01-purge-for-all/), [purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/)). Rate limits still differ: Free allows 5 tag-purge requests a minute (bucket of 25), with up to 100 tags per request. A normal publish uses one or two requests.

### Zone id and API token

1. Copy the **Zone ID** from the domain **Overview** page, in the **API** section at the bottom ([Find zone ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)).
2. Create an API token ([Create API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)): profile icon > **Settings**, then **API tokens** > **Create token** > **Start from scratch**. Give it **Zone** > **Cache Purge** on this zone only ([permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)). Copy the secret once.
3. Put the zone id in the install `.env` as `SITEBUILDER_CLOUDFLARE_ZONE_ID` and recreate the builder (`docker compose up -d`). A plain `restart` does not reload `.env`.
4. Store the token as either:
   - `SITEBUILDER_CLOUDFLARE_TOKEN` in `.env`, or
   - the `cloudflare_token` secret in **Settings, Integrations**.

`SITEBUILDER_CLOUDFLARE_TOKEN` wins when both are set. A demo install uses `SITEBUILDER_DEMO_CF_ZONE_ID` and `SITEBUILDER_DEMO_CF_TOKEN` instead.

## Let MCP, OAuth, and scripts through

Cloudflare's [Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/) is on by default. It challenges requests with no user agent or a non-standard one. [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/) (Free) and [Super Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/super-bot-fight-mode/) (Pro and above) challenge traffic that looks automated. Security Level can add a managed challenge. Those checks block plain HTTP clients: MCP clients, scripts, and the AI apps' servers.

They hit the builder hostname on:

- `/agent/` (MCP and the agent REST API)
- `/oauth/` (token, register, and revoke calls)
- `/.well-known/oauth-` (authorization-server and protected-resource metadata)

A browser opening the builder GUI is a separate path. Leave bot checks on for `/` and `/api/` unless you have a reason to skip them.

### WAF skip rule

A [custom rule with the Skip action](https://developers.cloudflare.com/waf/custom-rules/skip/) can skip Browser Integrity Check, Security Level, and Super Bot Fight Mode. It cannot skip Bot Fight Mode.

1. In the Cloudflare dashboard, go to **Security rules**.
2. Select **Create rule** > **Custom rules**.
3. Name it, for example `Skip bot checks on agent and OAuth`.
4. Match the builder hostname and those paths:

```
(http.host eq "builder.example.org" and (
  starts_with(http.request.uri.path, "/agent/")
  or starts_with(http.request.uri.path, "/oauth/")
  or starts_with(http.request.uri.path, "/.well-known/oauth-")
))
```

5. Under **Choose action**, select **Skip**.
6. Skip **Browser Integrity Check**, **Security Level**, and, if the plan has it, **All Super Bot Fight Mode rules**. Also skip **User Agent Blocking** if you use it. [Available skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/) lists the rest.
7. Select **Deploy**.

Check with a plain client (no browser user agent):

```bash
curl -sI https://builder.example.org/agent/v1/site
curl -sI https://builder.example.org/.well-known/oauth-authorization-server
```

You want the builder's own `401` or JSON metadata, not a Cloudflare challenge page.

### Bot Fight Mode cannot be skipped

[Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/) does not run on the Ruleset Engine. WAF custom rules, Skip, Bypass, and Allow have no effect on it ([limitations](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/), [false positives](https://developers.cloudflare.com/bots/troubleshooting/false-positives/)).

On a Free plan, Bot Fight Mode is zone-wide. To keep `/agent/` and `/oauth/` reachable:

- turn Bot Fight Mode **off** for the zone (**Security** > **Settings**, filter **Bot traffic**), or
- put the builder on a separate zone or hostname whose zone has Bot Fight Mode off.

Super Bot Fight Mode can stay on for the public site if the skip rule above includes **All Super Bot Fight Mode rules**.

If you later turn on [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/) in front of the builder, Access is a second door. AI connectors cannot sign in through Access. Bypass `/agent`, `/oauth`, and `/.well-known` as described in the repository's agent gateway notes, and set `SITEBUILDER_AGENT_ACCESS=bypass`. Access bypass and the WAF skip rule are different settings; MCP needs both when both products are on.

## After it works

Publish a page, then request it twice. The second response should be `cf-cache-status: HIT`. Connect an MCP client to `https://builder.example.org/agent/mcp` and confirm it is not challenged. See [Connect an AI by MCP](/guide/connect-ai).
