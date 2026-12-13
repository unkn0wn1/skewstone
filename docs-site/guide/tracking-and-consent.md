---
title: Tracking and consent
---

# Tracking and consent

Set tracking under **Settings, Tracking**. Named integrations take an id: Google Analytics 4, Google Tag Manager, Plausible, and optionally Cookiebot. Matomo, Umami and Fathom are presets on that same screen: you paste an address or a site id, and Skewstone stores a `tracking.scripts` entry. You can also add other scripts by https address, each marked `analytics`, `marketing` or `necessary`.

**Matomo** takes the https address of your Matomo (the origin only, such as `https://matomo.example.org`) and the numeric site id. The published page loads `matomo.js` from that address and sends visits to `matomo.php` there. Matomo sets cookies, so the script waits until a visitor accepts. **Don't ask** loads it straight away. The page's Content Security Policy allows that address for scripts, connections and images.

**Umami** takes the https address of your Umami and the website id. The tracker does not use cookies, so it loads straight away and does not show the banner. A self-hosted Umami is allowed for scripts and connections on that address. Umami Cloud (`https://cloud.umami.is`) loads its script from that host and sends data to `https://gateway.umami.is`. The page allows those two hosts and no others.

**Fathom** takes the site id only, such as `ABCDEFG`. The script is loaded from `https://cdn.usefathom.com`. Fathom does not use cookies, so it loads straight away and does not show the banner. The page allows that host for scripts, images and connections.

**Cloudflare Web Analytics** (`cloudflareWebAnalytics`, off by default) does not add a script. It only opens the published page's Content Security Policy so Cloudflare can inject its beacon: `https://static.cloudflareinsights.com` on `script-src`, and `https://cloudflareinsights.com` on `connect-src`. Automatic injection on a proxied site also reports to your own `/cdn-cgi/rum` path, which already fits `connect-src 'self'`. Like Plausible, the beacon is cookieless, so this setting does not show the consent banner.

A built-in consent banner appears when something needs consent (Google Analytics, Tag Manager, Matomo, or an extra script that is not marked necessary), visitors are asked first (the default), and Cookiebot is not set. Plausible, Umami, Fathom and Cloudflare Web Analytics are cookieless, so they never need the banner. If both a GA4 id and a Tag Manager id are set, the public site loads Tag Manager only; add the GA4 tag inside that container, or clear the Tag Manager id.

## Consent options

These are the settings on that screen (`consent` and `tagsBeforeConsent` in the site settings):

- **Ask visitors first** (`consent: banner`, the default). Google Consent Mode starts as denied until a visitor accepts. The built-in banner is used, unless a Cookiebot domain group id is set, in which case Cookiebot's own banner is used instead. You can optionally set the built-in banner's wording.
- **Don't ask** (`consent: none`). Consent Mode is left out entirely. Use this only where cookie laws do not apply.
- **Load Google tags before consent** (`tagsBeforeConsent`, off by default, and only offered when asking visitors first). Google tags load straight away with consent still denied (cookieless pings). Otherwise the tags wait until the visitor accepts. Matomo still waits until the visitor accepts.

Analytics and marketing extra scripts wait for consent the same way; necessary ones load straight away.
