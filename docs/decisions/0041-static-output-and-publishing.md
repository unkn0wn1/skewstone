# 0041: Static output and publishing

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0002](0002-no-varnish-cloudflare-mandatory.md), [0003](0003-static-output.md), [0004](0004-incremental-publish.md), [0013](0013-renditions-at-upload.md)

## Decision

A published site is files. nginx serves them. The public site keeps working when the builder is down.

A publish renders the pages that changed, with Vue's server renderer, and hard-links the rest into a new release directory. The release becomes current by switching a symlink. `server/services/publish.ts` and `server/services/release.ts` do this. There is no Vite compile step: `server/services/render.ts` and `server/theme/default.ts` say the bundle is hand-written. Do not add one.

Image renditions are made at upload, not on read. Widths are 320, 640, 960, 1280, 1920 and 2560, in AVIF and WebP (`RENDITION_WIDTHS` and `RENDITION_FORMATS` in `server/services/media.ts`). Documents and fonts are stored as uploaded. Alt text is not required at upload. A page that uses a photo with no alt text, and that is not marked decorative, cannot publish.

No Varnish. Cloudflare is recommended, not required. Caddy is the path without it.

There is no approver queue. Whoever may edit a thing may publish it. That rule lives in [0043](0043-access-roles-and-tokens.md).

## Today and target

**Today.** Changed pages, hard-links and the symlink are in `server/services/publish.ts` and `server/services/release.ts`. The bundle is hand-written (`server/services/render.ts`). Renditions are made at upload (`server/services/media.ts`). `tests/nginx-config.test.ts` covers the nginx config and checks that nothing under `deploy/` mentions Varnish. Alt text is not required at upload. A page that uses a photo with no alt text, and that is not marked decorative, cannot publish.

**Target.** The same publishing rules. There is no Vite compile step to add. Alt text is required where an image is used, not at upload ([0042](0042-one-core-and-ai-parity.md) section 8, item 1).

## Consequences

- A check that nginx serves a release, and that renditions are not generated on a page read, belongs on this record.
- A check that requires a Vite compile does not.

## Update, 17 December 2026

A section image that does not set its own alt text uses the alt text and decorative flag stored on the library photo. The check (`checksFor`) and the renderer do that when the page is read. The stored ref is left as written, so a later change to the library alt text is what the next publish shows. A section that sets its own alt text keeps it. The focal point stays on the library photo. A photo with no alt text, and not marked decorative, still cannot publish.
